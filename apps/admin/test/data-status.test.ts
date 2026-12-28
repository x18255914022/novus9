import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Состояние экрана без DOM: React вне рендера не работает, поэтому тест ведёт
 * состояние сам — по порядку вызовов useState, ровно как это делает React.
 * Порядок вызовов на экране «Данные» фиксирован, значит и адреса состояния фиксированы.
 */
const экран = vi.hoisted(() => {
  const значения = new Map<number, unknown>();
  let счётчик = 0;
  return {
    /** Ответ /api/refresh: тест подставляет нужный вид снимка. */
    ответRefresh: null as unknown,
    /** Новый рисунок экрана: счётчик хуков начинается заново, состояние остаётся. */
    начатьРендер(): void {
      счётчик = 0;
    },
    /** Полный сброс: состояние экрана не должно переходить из теста в тест. */
    сбросить(): void {
      значения.clear();
      счётчик = 0;
    },
    useState<T>(начальное: T | (() => T)): [T, (значение: T | ((прежнее: T) => T)) => void] {
      const номер = счётчик++;
      if (!значения.has(номер)) {
        значения.set(номер, typeof начальное === 'function' ? (начальное as () => T)() : начальное);
      }
      const setState = (значение: T | ((прежнее: T) => T)): void => {
        const прежнее = значения.get(номер) as T;
        значения.set(номер, typeof значение === 'function' ? (значение as (прежнее: T) => T)(прежнее) : значение);
      };
      return [значения.get(номер) as T, setState];
    }
  };
});

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    // Хуки React вне рендера бросают исключение: экран рисует сам тест.
    useState: экран.useState,
    // Эффекты не выполняются: экран не должен ходить в сеть при первом рисунке.
    useEffect: () => undefined,
    useMemo: <T,>(создание: () => T): T => создание()
  };
});

vi.mock('../src/api', () => ({
  api: {
    status: vi.fn(async () => ({
      sync: {
        lastSyncAt: 0,
        lastFullSyncAt: 0,
        lastError: null,
        lastErrorAt: 0,
        players: 0,
        historySince: null
      },
      historyDays: 0,
      estimated: false,
      segments: {}
    })),
    segments: vi.fn(async () => ({ segments: [] })),
    refresh: vi.fn(async () => экран.ответRefresh)
  }
}));

import { DataStatus } from '../src/pages/DataStatus';

/** Текст всех строк дерева элементов: экран проверяем по содержимому, без DOM. */
function текстЭкрана(узел: unknown): string {
  if (узел === null || узел === undefined || typeof узел === 'boolean') return '';
  if (typeof узел === 'string' || typeof узел === 'number') return String(узел);
  if (Array.isArray(узел)) return узел.map(текстЭкрана).join('');
  const элемент = узел as { props?: { children?: unknown } };
  return текстЭкрана(элемент.props?.children);
}

/** Кнопка «Обновить сейчас»: её обработчик запускает ручное обновление зеркала. */
function кнопкаОбновления(узел: unknown): { onClick?: () => void } | null {
  if (узел === null || узел === undefined || typeof узел === 'boolean') return null;
  if (Array.isArray(узел)) {
    for (const ребёнок of узел) {
      const найденная = кнопкаОбновления(ребёнок);
      if (найденная) return найденная;
    }
    return null;
  }
  const элемент = узел as {
    type?: unknown;
    props?: { type?: string; children?: unknown; onClick?: () => void };
  };
  if (элемент.type === 'button' && текстЭкрана(элемент.props?.children).includes('Обновить сейчас')) {
    return { onClick: элемент.props?.onClick };
  }
  return кнопкаОбновления(элемент.props?.children);
}

/**
 * Рисует экран «Данные», нажимает «Обновить сейчас» и возвращает текст экрана
 * после ответа сервера: так проверяется, что показывает сам экран, а не помощник.
 */
async function текстПослеОбновления(): Promise<string> {
  экран.начатьРендер();
  const кнопка = кнопкаОбновления(DataStatus());
  if (!кнопка?.onClick) throw new Error('На экране «Данные» нет кнопки «Обновить сейчас»');
  кнопка.onClick();
  // Ответ /api/refresh приходит отдельной задачей: ждём его перед следующим рисунком.
  await new Promise((готово) => setTimeout(готово, 0));
  экран.начатьРендер();
  return текстЭкрана(DataStatus());
}

beforeEach(() => {
  экран.сбросить();
  экран.ответRefresh = { sync: { lastError: '' } };
});

describe('экран «Данные»: вид снимка после ручного обновления', () => {
  it('без поля full вид снимка неизвестен: бейдж вида снимка не показывается', async () => {
    const текст = await текстПослеОбновления();
    expect(текст).not.toContain('Обновление выполнено');
    expect(текст).not.toContain('инкрементально');
  });

  it('полный снимок: бейдж сообщает полный снимок', async () => {
    экран.ответRefresh = { sync: { lastError: '' }, full: true };
    const текст = await текстПослеОбновления();
    expect(текст).toContain('Обновление выполнено: полный снимок');
  });

  it('инкрементальный снимок: бейдж сообщает инкрементальный снимок', async () => {
    экран.ответRefresh = { sync: { lastError: '' }, full: false };
    const текст = await текстПослеОбновления();
    expect(текст).toContain('Обновление выполнено: инкрементально');
  });
});
