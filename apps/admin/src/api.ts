import type {
  FactionDetailResponse,
  FactionsResponse,
  OverviewResponse,
  PlayerDetailResponse,
  PlayersResponse,
  SegmentsResponse,
  StatusResponse
} from './types';

/** Тексты ошибок дашборда — по-русски: системные тексты браузера в интерфейс не попадают. */
const NETWORK_ERROR = 'сервер дашборда недоступен';

async function requestJson<T>(path: string, init: RequestInit): Promise<T> {
  // В тексте ошибки — путь без query-строки: строка запроса длинная и пользователю ничего не даёт.
  const shortPath = path.split('?')[0];
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new Error(`${NETWORK_ERROR}: запрос ${shortPath} не выполнен`);
  }
  if (!response.ok) throw new Error(`запрос ${shortPath} не удался: ${response.status}`);
  try {
    return (await response.json()) as T;
  } catch {
    throw new Error(`${NETWORK_ERROR}: ответ на запрос ${shortPath} не разобран`);
  }
}

async function getJson<T>(path: string): Promise<T> {
  return requestJson<T>(path, { headers: { Accept: 'application/json' } });
}

async function postJson<T>(path: string): Promise<T> {
  return requestJson<T>(path, { method: 'POST', headers: { Accept: 'application/json' } });
}

export const api = {
  status: () => getJson<StatusResponse>('/api/status'),
  overview: (days = 30) => getJson<OverviewResponse>(`/api/overview?days=${days}`),
  factions: () => getJson<FactionsResponse>('/api/factions'),
  faction: (id: string) => getJson<FactionDetailResponse>(`/api/factions/${encodeURIComponent(id)}`),
  players: (query: string) => getJson<PlayersResponse>(`/api/players?${query}`),
  player: (id: string) => getJson<PlayerDetailResponse>(`/api/players/${encodeURIComponent(id)}`),
  segments: () => getJson<SegmentsResponse>('/api/segments'),
  // Поле full может отсутствовать в ответе старого сервера: вид снимка тогда неизвестен.
  refresh: () => postJson<{ sync: StatusResponse['sync']; full?: boolean }>('/api/refresh')
};

/** Ссылка на CSV-выгрузку с теми же фильтрами, что и таблица. */
export function csvUrl(query: string): string {
  return `/api/players.csv?${query}`;
}
