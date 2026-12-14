import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Hub } from './app';

export function createHub(server: Server): Hub {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clients = new Set<WebSocket>();
  wss.on('connection', (socket) => {
    clients.add(socket);
    socket.on('close', () => clients.delete(socket));
  });
  return {
    broadcast(message) {
      const text = JSON.stringify(message);
      for (const socket of clients) if (socket.readyState === 1) socket.send(text);
    },
    add() {}
  };
}
