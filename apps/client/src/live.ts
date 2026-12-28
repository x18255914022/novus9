export const LIVE_EVENT = 'novus:live';

export interface LiveMessage {
  type: 'faction' | 'chipwar';
  faction?: string;
  pot?: number;
  ranking?: unknown[];
  microSeason?: unknown;
}

/**
 * Подключается к /ws и переподключается через 5 секунд после обрыва.
 * Возвращает функцию, которая закрывает соединение.
 */
export function connectLive(onChipWar: () => void): () => void {
  let socket: WebSocket | null = null;
  let retry: number | null = null;
  let closed = false;

  const open = () => {
    if (closed) return;
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    socket.addEventListener('message', (event) => {
      let message: LiveMessage;
      try {
        message = JSON.parse(String(event.data)) as LiveMessage;
      } catch {
        return;
      }
      if (message.type === 'chipwar') onChipWar();
      document.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: message }));
    });
    socket.addEventListener('close', () => {
      if (!closed) retry = window.setTimeout(open, 5000);
    });
  };
  open();

  return () => {
    closed = true;
    if (retry !== null) window.clearTimeout(retry);
    socket?.close();
  };
}
