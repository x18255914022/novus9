let offset = 0;

/** Запоминает расхождение часов сервера и клиента (serverTime - локальное время). */
export function syncServerTime(serverTime: number, clientTime = Date.now()): void {
  if (!Number.isFinite(serverTime)) return;
  offset = serverTime - clientTime;
}

/**
 * Синхронизирует часы по ответу сервера с учётом задержки: serverTime — время сервера
 * в момент обработки запроса, поэтому сравниваем его с серединой интервала отправки и приёма.
 */
export function syncServerTimeFromResponse(serverTime: number, sentAt: number, receivedAt = Date.now()): void {
  syncServerTime(serverTime, sentAt + (receivedAt - sentAt) / 2);
}

/** Текущее время по часам сервера: от него считаются все игровые таймеры. */
export function serverNow(): number {
  return Date.now() + offset;
}
