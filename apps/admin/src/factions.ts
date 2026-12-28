import { toNumber } from './sanitize';
import type { FactionDetailResponse, FactionSummary, FactionsResponse } from './types';

/** Строка сводки по фракции: числа приводим к ожидаемому виду. */
export function sanitizeFaction(row: Partial<FactionSummary> | null | undefined): FactionSummary {
  const value = row ?? {};
  return {
    faction: typeof value.faction === 'string' ? value.faction : '',
    name: typeof value.name === 'string' ? value.name : '',
    players: toNumber(value.players),
    active1d: toNumber(value.active1d),
    active7d: toNumber(value.active7d),
    mined: toNumber(value.mined),
    deposited: toNumber(value.deposited),
    contribution: toNumber(value.contribution),
    pot: toNumber(value.pot),
    seasonScore: toNumber(value.seasonScore),
    drill5: toNumber(value.drill5),
    place: typeof value.place === 'number' && Number.isFinite(value.place) ? value.place : null,
    multiplier: toNumber(value.multiplier),
    drillDistribution: Array.isArray(value.drillDistribution)
      ? value.drillDistribution.map((item) => ({ drill: toNumber(item?.drill), count: toNumber(item?.count) }))
      : []
  };
}

/**
 * Список фракций из ответа сервера: без массива фракций сравнивать нечего,
 * это отдельное состояние, а не тихий пустой экран.
 */
export function sanitizeFactionList(raw: unknown): FactionSummary[] | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<FactionsResponse>;
  if (!Array.isArray(value.factions)) return null;
  const rows: FactionSummary[] = [];
  for (const row of value.factions) {
    const summary = sanitizeFaction(row as Partial<FactionSummary>);
    // Без кода фракции строка бессмысленна: ни ссылки, ни ключа в словаре.
    if (summary.faction === '') continue;
    rows.push(summary);
  }
  return rows;
}

/** Строка топа по вкладу: без id строка бессмысленна — её не показываем. */
function sanitizeTopPlayer(
  row: Partial<FactionDetailResponse['topPlayers'][number]> | null | undefined
): FactionDetailResponse['topPlayers'][number] | null {
  const value = row ?? {};
  if (typeof value.id !== 'string' || value.id === '') return null;
  return {
    id: value.id,
    name: typeof value.name === 'string' ? value.name : '',
    contribution: toNumber(value.contribution),
    deposited: toNumber(value.deposited),
    drill: toNumber(value.drill),
    segment: typeof value.segment === 'string' ? value.segment : ''
  };
}

/** Строка истории котла: числа и дату приводим к ожидаемому виду. */
function sanitizeTimelineRow(
  row: Partial<FactionDetailResponse['potTimeline'][number]> | null | undefined
): FactionDetailResponse['potTimeline'][number] {
  const value = row ?? {};
  return {
    day: toNumber(value.day),
    date: typeof value.date === 'string' ? value.date : '',
    pot: toNumber(value.pot),
    seasonScore: toNumber(value.seasonScore)
  };
}

/**
 * Детали фракции: без кода фракции, топа игроков и истории котла детали показать нельзя.
 * Неполный ответ — отдельное состояние, а не исключение на весь экран.
 */
export function sanitizeFactionDetail(raw: unknown): FactionDetailResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<FactionDetailResponse>;
  if (typeof value.faction !== 'string' || value.faction === '') return null;
  if (!Array.isArray(value.topPlayers) || !Array.isArray(value.potTimeline)) return null;
  return {
    ...sanitizeFaction(value),
    topPlayers: value.topPlayers
      .map((row) => sanitizeTopPlayer(row as Partial<FactionDetailResponse['topPlayers'][number]>))
      .filter((row): row is FactionDetailResponse['topPlayers'][number] => row !== null),
    potTimeline: value.potTimeline.map((row) =>
      sanitizeTimelineRow(row as Partial<FactionDetailResponse['potTimeline'][number]>)
    )
  };
}
