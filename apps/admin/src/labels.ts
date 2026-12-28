import { useEffect, useMemo, useState } from 'react';
import { FACTION_NAMES } from '@novus/shared';
import { api } from './api';
import { isPrototypeKey, toNumber } from './sanitize';
import type { GameStateResponse, StatusResponse } from './types';

/** Состояние статуса дашборда: ответ /api/status и ошибка его загрузки. */
export interface DashboardStatus {
  status: StatusResponse | null;
  error: string | null;
}

/** Статус и словарь названий фракций из одной подписки на общий кэш. */
export interface DashboardData extends DashboardStatus {
  factionNames: Map<string, string>;
}

/**
 * Текст ошибки для бейджа: берём только из Error, иначе запасной русский текст —
 * бейдж не должен остаться пустым. Общий помощник для всех экранов дашборда.
 */
export function dashboardErrorMessage(cause: unknown, fallback = 'не удалось получить данные дашборда'): string {
  if (cause instanceof Error && cause.message.trim()) return cause.message;
  return fallback;
}

/**
 * Состояние игры из ответа: без season и chipwars его читать нельзя.
 * Такой ответ приводит к пустому зеркалу (null), а не к падению экрана:
 * season и chipwars читаются на странице «Данные».
 * Массив вместо season — тоже непригодное состояние: typeof массива даёт «object»,
 * поэтому массив отбраковывается отдельно.
 */
function sanitizeGame(raw: unknown): GameStateResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<GameStateResponse>;
  if (!value.season || typeof value.season !== 'object' || Array.isArray(value.season)) return null;
  if (!Array.isArray(value.chipwars)) return null;
  return value as GameStateResponse;
}

/**
 * Статус из ответа сервера: обязательные поля приводим к ожидаемому виду.
 * Без sync ответ непригоден — это ошибка загрузки, а не тихий пустой статус:
 * иначе шапка и «Обзор» упали бы на нестандартном ответе.
 */
function sanitizeStatus(raw: unknown): StatusResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<StatusResponse>;
  const sync = value.sync;
  if (!sync || typeof sync !== 'object') return null;
  const historyDays = toNumber(value.historyDays);
  return {
    sync: {
      lastSyncAt: toNumber(sync.lastSyncAt),
      lastFullSyncAt: toNumber(sync.lastFullSyncAt),
      lastError: typeof sync.lastError === 'string' ? sync.lastError : null,
      lastErrorAt: toNumber(sync.lastErrorAt),
      players: toNumber(sync.players),
      historySince:
        sync.historySince === null || sync.historySince === undefined ? null : toNumber(sync.historySince)
    },
    historyDays,
    estimated: typeof value.estimated === 'boolean' ? value.estimated : historyDays < 30,
    segments: value.segments && typeof value.segments === 'object' ? (value.segments as Record<string, number>) : {},
    game: sanitizeGame(value.game)
  };
}

/** Подписчики состояния статуса: все экраны видят один и тот же ответ. */
type Listener = (next: DashboardStatus) => void;

const listeners = new Set<Listener>();
let current: DashboardStatus = { status: null, error: null };
/** Промис ответа /api/status: запрос уходит один раз за жизнь страницы. */
let request: Promise<StatusResponse> | null = null;
/** Номер текущего запроса: устаревший ответ не должен затирать свежий. */
let requestId = 0;

function publish(next: DashboardStatus): void {
  current = next;
  for (const listener of listeners) listener(next);
}

/** Запрашивает статус один раз и раздаёт ответ всем подписчикам. */
function loadStatus(): void {
  if (request) return;
  const id = (requestId += 1);
  const pending: Promise<StatusResponse> = api
    .status()
    .then((value) => {
      const status = sanitizeStatus(value);
      if (!status) throw new Error('Ответ сервера неполный — статус дашборда неизвестен');
      return status;
    })
    .catch((cause: unknown) => {
      // Неудачу не держим: следующая попытка снова должна обратиться к серверу.
      // Чужой (устаревший) запрос текущий промис не трогает.
      if (id === requestId) request = null;
      throw cause;
    });
  request = pending;
  pending.then(
    (value) => {
      if (id === requestId) publish({ status: value, error: null });
    },
    (cause: unknown) => {
      if (id === requestId) {
        // Последнее известное состояние зеркала при сбое повторного запроса не теряем:
        // таблица состояния описывает последнее известное, а не результат запроса.
        publish({ status: current.status, error: dashboardErrorMessage(cause) });
      }
    }
  );
}

/**
 * Сбрасывает общий кэш статуса и запрашивает его заново.
 * После ручного обновления данных зеркала шапка и страницы должны видеть свежий ответ:
 * запрос уходит один раз, ответ получают все подписчики.
 */
export function resetDashboardStatus(): void {
  request = null;
  loadStatus();
}

/**
 * Статус дашборда: ответ /api/status и ошибка загрузки.
 * Ответ общий для всех экранов — и шапки, и страниц.
 */
export function useDashboardStatus(): DashboardStatus {
  const [state, setState] = useState<DashboardStatus>(current);

  useEffect(() => {
    const listener = (next: DashboardStatus): void => setState(next);
    listeners.add(listener);
    // Ответ мог прийти между рендером и подпиской — берём актуальное состояние.
    setState(current);
    loadStatus();
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return state;
}

/**
 * Словарь названий фракций: код фракции → русское название.
 * Источники по убыванию приоритета:
 * 1) /api/status → game.constants.factionNames — сервер знает названия, в том числе добавленных позже;
 * 2) FACTION_NAMES из @novus/shared — та же константа, что у игрового сервера;
 * 3) исходный код фракции — если названия нет ни там, ни там.
 *
 * Словарь — Map, а не объект: ключ из строки игрока не должен доставать член прототипа.
 */
export function buildFactionNames(status: StatusResponse | null): Map<string, string> {
  const names = new Map<string, string>();
  // Откат на константу игры: пока в зеркале нет состояния игры, названия всё равно есть.
  for (const [code, label] of Object.entries(FACTION_NAMES)) {
    if (isPrototypeKey(code)) continue;
    names.set(code, label);
  }
  const fromServer = status?.game?.constants?.factionNames;
  if (fromServer && typeof fromServer === 'object') {
    for (const [code, label] of Object.entries(fromServer)) {
      if (isPrototypeKey(code)) continue;
      if (typeof label !== 'string' || label.trim() === '') continue;
      names.set(code, label);
    }
  }
  return names;
}

/** Подпись фракции: неизвестный код показываем как есть. */
export function factionLabel(names: Map<string, string>, faction: string): string {
  return names.get(faction) ?? faction;
}

/**
 * Статус и словарь названий фракций из одной подписки на общий кэш:
 * экран не должен подписываться на один и тот же ответ дважды.
 */
export function useDashboardData(): DashboardData {
  const { status, error } = useDashboardStatus();
  const factionNames = useMemo(() => buildFactionNames(status), [status]);
  return { status, error, factionNames };
}

/** Словарь названий фракций для экранов: тот же, что у шапки и «Обзора». */
export function useFactionNames(): Map<string, string> {
  return useDashboardData().factionNames;
}
