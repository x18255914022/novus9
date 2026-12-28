import { sanitizePlayerRow } from './player';
import { isPrototypeKey, toNumber } from './sanitize';
import type { PlayerRowResponse, PlayersResponse } from './types';

/**
 * Счётчики сегментов из ответа: только строковые ключи и числа.
 * Ключ, совпадающий с членом прототипа, пропускаем: такой ключ не должен
 * подменять свойства объекта.
 */
function sanitizeSegmentCounts(raw: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key === '' || isPrototypeKey(key)) continue;
    result[key] = toNumber(value);
  }
  return result;
}

/**
 * Ответ списка игроков приводится к ожидаемому виду: строки — проверкой типа,
 * числа — через toNumber, segments — запись чисел.
 * Нестандартное тело (не объект или rows не массив) — это null: экран показывает
 * понятное состояние, а не падает.
 */
export function sanitizePlayers(raw: unknown): PlayersResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<PlayersResponse>;
  if (!Array.isArray(value.rows)) return null;
  const rows: PlayerRowResponse[] = [];
  for (const row of value.rows) {
    // Строкой может прийти что угодно: в таблице нужны только объекты игроков.
    if (!row || typeof row !== 'object') continue;
    rows.push(sanitizePlayerRow(row as Partial<PlayerRowResponse>));
  }
  const historyDays = toNumber(value.historyDays);
  // Поле total может отсутствовать или быть не числом: тогда берём число строк
  // страницы, иначе шапка скажет «ничего не найдено» при нарисованных строках.
  const total =
    typeof value.total === 'number' && Number.isFinite(value.total) ? value.total : rows.length;
  return {
    rows,
    total,
    // Номер страницы и её размер — положительные числа: иначе пагинация считает вслепую.
    page: Math.max(1, toNumber(value.page)),
    pageSize: Math.max(1, toNumber(value.pageSize)),
    segments: sanitizeSegmentCounts(value.segments),
    historyDays,
    estimated: typeof value.estimated === 'boolean' ? value.estimated : historyDays < 30
  };
}
