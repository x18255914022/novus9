import { isPrototypeKey, toNumber } from './sanitize';
import type { PlayerDetailResponse, PlayerRowResponse } from './types';

/** Профиль игрока: поля строки списка плюс показатели карточки. */
type PlayerProfile = PlayerDetailResponse['player'];

/** Дневной срез игрока из ответа сервера. */
type DailyRow = PlayerDetailResponse['daily'][number];

/**
 * Словарь «уровень → количество»: только строковые ключи и числа.
 * Ключ, совпадающий с членом прототипа, пропускаем: такой ключ в ответе
 * сервера не должен подменять свойства объекта.
 */
function sanitizeLevelMap(raw: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return result;
  for (const [level, value] of Object.entries(raw as Record<string, unknown>)) {
    if (level === '' || isPrototypeKey(level)) continue;
    result[level] = toNumber(value);
  }
  return result;
}

/** Оружие игрока: в списке могут быть только строки. */
function sanitizeWeapons(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string');
}

/**
 * Строка игрока из ответа сервера: нечисловое значение — ноль, нестроковое —
 * пустая строка. Так таблица и карточка показывают нули вместо NaN и пустых подписей.
 */
export function sanitizePlayerRow(
  row: Partial<PlayerRowResponse> | null | undefined
): PlayerRowResponse {
  const value = row ?? {};
  return {
    id: typeof value.id === 'string' ? value.id : '',
    name: typeof value.name === 'string' ? value.name : '',
    platform: typeof value.platform === 'string' ? value.platform : '',
    faction: typeof value.faction === 'string' ? value.faction : '',
    createdAt: toNumber(value.createdAt),
    lastActiveAt: toNumber(value.lastActiveAt),
    drill: toNumber(value.drill),
    radar: toNumber(value.radar),
    totalMined: toNumber(value.totalMined),
    totalStock: toNumber(value.totalStock),
    rareMined: toNumber(value.rareMined),
    processed: toNumber(value.processed),
    deposited: toNumber(value.deposited),
    contribution: toNumber(value.contribution),
    dailyStreak: toNumber(value.dailyStreak),
    ageDays: toNumber(value.ageDays),
    daysSinceLastSeen: toNumber(value.daysSinceLastSeen),
    activeDays30: toNumber(value.activeDays30),
    drillPerDay: toNumber(value.drillPerDay),
    minedPerDay: toNumber(value.minedPerDay),
    depositedPerDay: toNumber(value.depositedPerDay),
    progressIndex: toNumber(value.progressIndex),
    churnRisk: toNumber(value.churnRisk),
    segment: typeof value.segment === 'string' ? value.segment : '',
    estimated: typeof value.estimated === 'boolean' ? value.estimated : false
  };
}

/**
 * Профиль игрока: строка списка плюс показатели карточки.
 * Числа приводим к ожидаемому виду — так карточка показывает нули вместо NaN.
 */
function sanitizeProfile(row: Partial<PlayerProfile> | null | undefined): PlayerProfile {
  const value = row ?? {};
  return {
    ...sanitizePlayerRow(value),
    pendingDrill: toNumber(value.pendingDrill),
    storage: toNumber(value.storage),
    reactor: toNumber(value.reactor),
    comm: toNumber(value.comm),
    teleport: toNumber(value.teleport),
    processorAuto: toNumber(value.processorAuto),
    processorSmelt: toNumber(value.processorSmelt),
    dailyTaps: toNumber(value.dailyTaps),
    dailyMined: toNumber(value.dailyMined),
    dailyProcessed: toNumber(value.dailyProcessed),
    dailyDeposited: toNumber(value.dailyDeposited),
    logins30d: toNumber(value.logins30d),
    minedByLevel: sanitizeLevelMap(value.minedByLevel),
    stockByLevel: sanitizeLevelMap(value.stockByLevel),
    weapons: sanitizeWeapons(value.weapons),
    enhancerCount: toNumber(value.enhancerCount),
    enhancerPower: toNumber(value.enhancerPower)
  };
}

/** Дневной срез игрока: числа и дату приводим к ожидаемому виду, чтобы график не ломался. */
function sanitizeDaily(row: Partial<DailyRow> | null | undefined): DailyRow {
  const value = row ?? {};
  return {
    day: toNumber(value.day),
    date: typeof value.date === 'string' ? value.date : '',
    drill: toNumber(value.drill),
    mined: toNumber(value.mined),
    deposited: toNumber(value.deposited),
    active: value.active === true
  };
}

/**
 * Живое состояние фракции: без него блок «Вклад в котёл фракции» не показывается.
 * Значения всё равно приводим к ожидаемому виду — числа и строки.
 */
function sanitizeFaction(raw: unknown): PlayerDetailResponse['faction'] {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<NonNullable<PlayerDetailResponse['faction']>>;
  return {
    faction: typeof value.faction === 'string' ? value.faction : '',
    name: typeof value.name === 'string' ? value.name : '',
    pot: toNumber(value.pot),
    seasonScore: toNumber(value.seasonScore)
  };
}

/**
 * Карточка игрока из ответа сервера: без профиля и без истории показать нечего.
 * Неполный ответ — отдельное состояние, а не исключение на весь экран:
 * экран сам решает, что показать при неполном ответе.
 */
export function sanitizePlayerDetail(raw: unknown): PlayerDetailResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<PlayerDetailResponse>;
  if (!value.player || typeof value.player !== 'object') return null;
  if (!Array.isArray(value.daily)) return null;
  const player = sanitizeProfile(value.player);
  // Без id это не тот игрок, которого запросили: карточку показывать нельзя.
  if (player.id === '') return null;
  return {
    player,
    daily: value.daily.map((row) => sanitizeDaily(row)),
    faction: sanitizeFaction(value.faction)
  };
}
