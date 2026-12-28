export interface ServerConfig {
  tgBotToken: string;
  vkAppSecret: string;
  desantSecret: string;
  secondGameUrl: string;
  /** Вход без подписи платформы (platform: 'dev'): включён, пока NODE_ENV не production, либо явно задан ALLOW_DEV_AUTH=1. */
  allowDevAuth: boolean;
  /** Токен доступа к админ-эндпоинтам. Пусто — админ-эндпоинты отдают 503. */
  adminToken?: string;
}

export function configFromEnv(env: NodeJS.ProcessEnv): ServerConfig {
  return {
    tgBotToken: env.TG_BOT_TOKEN ?? '',
    vkAppSecret: env.VK_APP_SECRET ?? '',
    desantSecret: env.DESANT_SECRET ?? '',
    secondGameUrl: env.SECOND_GAME_URL ?? '',
    allowDevAuth: env.ALLOW_DEV_AUTH ? env.ALLOW_DEV_AUTH === '1' : env.NODE_ENV !== 'production',
    adminToken: env.ADMIN_API_TOKEN ?? ''
  };
}

/** Сколько живут параметры запуска: старые подписи не принимаются, чтобы перехваченную ссылку нельзя было переиграть. */
export const AUTH_MAX_AGE_MS = 24 * 3600 * 1000;

/** Сколько живёт токен сессии: после этого срока нужен повторный вход. */
export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
