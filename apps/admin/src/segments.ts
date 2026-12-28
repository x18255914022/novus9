import { isPrototypeKey } from './sanitize';
import type { SegmentsResponse } from './types';

/**
 * Сегменты из ответа сервера: записи без строкового id пропускаем.
 * Клиент не должен падать на нестандартном ответе.
 */
export function sanitizeSegments(raw: unknown): SegmentsResponse['segments'] {
  if (!Array.isArray(raw)) return [];
  const items: SegmentsResponse['segments'] = [];
  for (const item of raw as { id?: unknown; label?: unknown; count?: unknown }[]) {
    if (!item || typeof item.id !== 'string' || item.id === '') continue;
    items.push({
      id: item.id,
      label: typeof item.label === 'string' ? item.label : '',
      count: typeof item.count === 'number' ? item.count : 0
    });
  }
  return items;
}

/**
 * Словарь подписей сегментов из ответа /api/segments.
 * Серверные модули в клиентском коде не импортируем: подписи приходят данными.
 */
export function buildSegmentLabels(segments: SegmentsResponse['segments']): Map<string, string> {
  const labels = new Map<string, string>();
  for (const segment of segments) {
    // Подписи может не быть или она может быть не строкой: тогда сегмент покажем кодом.
    const label = typeof segment?.label === 'string' ? segment.label.trim() : '';
    if (label === '') continue;
    // Ключ может совпасть с членом прототипа: такую подпись не подставляем.
    if (isPrototypeKey(segment.id)) continue;
    labels.set(segment.id, label);
  }
  return labels;
}

/** Подпись сегмента: нет подписи — показываем исходный код, пустой строки быть не должно. */
export function segmentLabel(segment: string, labels: Map<string, string>): string {
  return labels.get(segment) ?? segment;
}
