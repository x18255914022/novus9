import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { FACTIONS, type FactionId, type PlayerState } from '@novus/shared';
import { AUTH_MAX_AGE_MS, type ServerConfig } from './config';
import type { PlayerService } from './game/player-service';
import type { PlayerStore } from './persistence/player-store';
import { hashSessionToken, type SessionStore } from './persistence/session-store';

export interface AuthPayload {
  platform: 'tg' | 'vk' | 'dev';
  initData?: string;
  vkParams?: string;
  devUid?: string;
  name?: string;
  faction?: FactionId;
}

export interface Identity {
  id: string;
  name: string;
}

export interface AuthDeps {
  config: ServerConfig;
  players: PlayerStore;
  sessions: SessionStore;
  playerService: PlayerService;
  newId: () => string;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function verifyTelegram(initData: string, botToken: string, now: number): Identity | null {
  if (!botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const dataCheck = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(dataCheck).digest('hex');
  if (!safeEqual(hash, expected)) return null;
  // Параметры запуска живут сутки: перехваченную ссылку нельзя переиграть бесконечно.
  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || now - authDate * 1000 > AUTH_MAX_AGE_MS) return null;
  const user = params.get('user');
  if (!user) return null;
  let parsed: { id?: number | string; first_name?: string; last_name?: string } | null;
  try {
    parsed = JSON.parse(user);
  } catch {
    return null;
  }
  if (!parsed || (typeof parsed.id !== 'number' && typeof parsed.id !== 'string')) return null;
  const name = [parsed.first_name, parsed.last_name].filter(Boolean).join(' ').trim();
  return { id: String(parsed.id), name: name || `Игрок ${parsed.id}` };
}

export function verifyVk(params: URLSearchParams, secret: string, now: number): Identity | null {
  if (!secret) return null;
  const sign = params.get('sign');
  const userId = params.get('vk_user_id');
  if (!sign || !userId) return null;
  // VK подписывает только параметры, начинающиеся с vk_.
  const query = [...params.entries()]
    .filter(([key]) => key !== 'sign' && key.startsWith('vk_'))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
  const expected = createHmac('sha256', secret).update(query).digest('base64url');
  if (!safeEqual(sign, expected)) return null;
  const ts = Number(params.get('vk_ts'));
  if (!Number.isFinite(ts) || now - ts * 1000 > AUTH_MAX_AGE_MS) return null;
  // Имя приходит подписанными параметрами запуска (если приложение их запросило): к API VK не ходим.
  const name = [params.get('vk_first_name'), params.get('vk_last_name')]
    .map((part) => part?.trim() ?? '')
    .filter(Boolean)
    .join(' ');
  return { id: userId, name: name || `Игрок ${userId}` };
}

/**
 * Вход: проверка подписи платформы, создание игрока при первом входе и сессии.
 * В sessions хранится только sha256(token); клиенту отдаётся сырой токен.
 */
export async function authenticate(
  deps: AuthDeps,
  payload: AuthPayload,
  now: number
): Promise<{ token: string; state: PlayerState; isNew: boolean }> {
  const { config, players, sessions, playerService, newId } = deps;
  let identity: Identity | null = null;
  if (payload.platform === 'tg') identity = payload.initData ? verifyTelegram(payload.initData, config.tgBotToken, now) : null;
  else if (payload.platform === 'vk') identity = payload.vkParams ? verifyVk(new URLSearchParams(payload.vkParams), config.vkAppSecret, now) : null;
  else if (payload.platform === 'dev' && config.allowDevAuth && payload.devUid) {
    identity = { id: payload.devUid, name: payload.name?.trim() || 'Старатель' };
  }
  if (!identity) throw new Error('unauthorized');

  const platform = payload.platform;
  let playerId = await players.findId(platform, identity.id);
  let isNew = false;
  if (!playerId) {
    const faction = payload.faction;
    if (!faction) throw new Error('faction required');
    if (!FACTIONS.includes(faction)) throw new Error('invalid faction');
    playerId = newId();
    await playerService.create({ id: playerId, platform, platformUid: identity.id, name: identity.name, faction }, now);
    isNew = true;
  }
  const token = randomBytes(32).toString('hex');
  await sessions.create(playerId, hashSessionToken(token), now);
  const stored = await players.read(playerId);
  if (!stored) throw new Error('unauthorized');
  return { token, state: stored.state, isNew };
}
