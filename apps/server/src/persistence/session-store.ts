import { createHash } from 'node:crypto';

export interface SessionStore {
  /** Удаляет истёкшие сессии и сохраняет новую (tokenHash = sha256-hex токена клиента). */
  create(playerId: string, tokenHash: string, now: number): Promise<void>;
  findPlayerId(tokenHash: string, now: number): Promise<string | null>;
  revoke(tokenHash: string): Promise<void>;
}

/** Хэш токена сессии для хранения в БД: сырой токен в базе не лежит. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
