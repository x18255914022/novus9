export interface ServerConfig {
  tgBotToken: string;
  vkAppSecret: string;
  desantSecret: string;
  secondGameUrl: string;
  /** Вход без подписи платформы (platform: 'dev'): только ALLOW_DEV_AUTH=1 и NODE_ENV !== production. */
  allowDevAuth: boolean;
  /** Токен доступа к админ-эндпоинтам. Пусто — админ-эндпоинты отдают 503. */
  adminToken?: string;
  /** Адрес PostgreSQL; в production обязателен. */
  databaseUrl: string;
  /** Размер пула pg.Pool (DB_POOL_SIZE, по умолчанию 15). */
  dbPoolSize: number;
  /** Порт HTTP/WS (PORT, целое 1..65535, по умолчанию 3000). */
  port: number;
  /** Сколько прокси доверять в X-Forwarded-For (TRUST_PROXY, по умолчанию 0). */
  trustProxy: number;
  /** Уровень логов (LOG_LEVEL, по умолчанию info). */
  logLevel: string;
  /** Токен /metrics; пусто — используется adminToken (T2.1). */
  metricsToken?: string;
}

/** Сколько живут параметры запуска: старые подписи не принимаются, чтобы перехваченную ссылку нельзя было переиграть. */
export const AUTH_MAX_AGE_MS = 24 * 3600 * 1000;

/** Сколько живёт токен сессии: после этого срока нужен повторный вход. */
export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;

function readInt(value: string | undefined, fallback: number, min: number, max: number, name: string, problems: string[]): number {
  const raw = value?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    problems.push(`${name} должен быть целым числом ${min}..${max}`);
    return fallback;
  }
  return parsed;
}

/**
 * Собирает конфиг из окружения или бросает ошибку со списком всех проблем сразу.
 * production: обязательны DATABASE_URL и хотя бы один секрет платформы; PORT — целый.
 * allowDevAuth fail-closed: только явный ALLOW_DEV_AUTH=1 и не production.
 */
export function configFromEnv(env: NodeJS.ProcessEnv): ServerConfig {
  const problems: string[] = [];
  const production = env.NODE_ENV === 'production';
  const databaseUrl = env.DATABASE_URL?.trim() ?? '';
  const tgBotToken = env.TG_BOT_TOKEN ?? '';
  const vkAppSecret = env.VK_APP_SECRET ?? '';
  if (production && !databaseUrl) problems.push('DATABASE_URL обязателен в production');
  if (production && !tgBotToken.trim() && !vkAppSecret.trim()) {
    problems.push('в production нужен хотя бы один секрет платформы: TG_BOT_TOKEN или VK_APP_SECRET');
  }
  const port = readInt(env.PORT, 3000, 1, 65535, 'PORT', problems);
  const trustProxy = readInt(env.TRUST_PROXY, 0, 0, 1_000_000, 'TRUST_PROXY', problems);
  const dbPoolSize = readInt(env.DB_POOL_SIZE, 15, 1, 1_000, 'DB_POOL_SIZE', problems);
  if (problems.length > 0) throw new Error(`ошибка конфигурации: ${problems.join('; ')}`);
  return {
    tgBotToken,
    vkAppSecret,
    desantSecret: env.DESANT_SECRET ?? '',
    secondGameUrl: env.SECOND_GAME_URL ?? '',
    allowDevAuth: env.ALLOW_DEV_AUTH === '1' && !production,
    adminToken: env.ADMIN_API_TOKEN ?? '',
    databaseUrl,
    dbPoolSize,
    port,
    trustProxy,
    logLevel: env.LOG_LEVEL?.trim() || 'info',
    metricsToken: env.METRICS_TOKEN?.trim() || undefined
  };
}
