export interface ServerConfig {
  tgBotToken: string;
  vkAppSecret: string;
  desantSecret: string;
  secondGameUrl: string;
  /** Вход без подписи платформы (platform: 'dev') — только для локальной разработки. */
  allowDevAuth: boolean;
}

export function configFromEnv(env: NodeJS.ProcessEnv): ServerConfig {
  return {
    tgBotToken: env.TG_BOT_TOKEN ?? '',
    vkAppSecret: env.VK_APP_SECRET ?? '',
    desantSecret: env.DESANT_SECRET ?? '',
    secondGameUrl: env.SECOND_GAME_URL ?? '',
    allowDevAuth: env.ALLOW_DEV_AUTH === '1'
  };
}

/** Сколько живут параметры запуска: старые подписи не принимаются, чтобы перехваченную ссылку нельзя было переиграть. */
export const AUTH_MAX_AGE_MS = 24 * 3600 * 1000;
