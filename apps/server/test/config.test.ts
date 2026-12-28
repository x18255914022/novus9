import { describe, expect, it } from 'vitest';
import { configFromEnv } from '../src/config';

const PROD_ENV = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://novus:novus@localhost:5432/novus',
  TG_BOT_TOKEN: 'bot-token'
};

function errorMessage(env: Record<string, string>): string {
  try {
    configFromEnv(env as NodeJS.ProcessEnv);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('ожидалась ошибка конфигурации');
}

describe('конфигурация', () => {
  it('значения по умолчанию в development', () => {
    const config = configFromEnv({});
    expect(config.allowDevAuth).toBe(false);
    expect(config.databaseUrl).toBe('');
    expect(config.dbPoolSize).toBe(15);
    expect(config.port).toBe(3000);
    expect(config.trustProxy).toBe(0);
    expect(config.logLevel).toBe('info');
    expect(config.metricsToken).toBeUndefined();
    expect(config.adminToken).toBe('');
  });

  it('читает значения из окружения', () => {
    const config = configFromEnv({
      DATABASE_URL: ' postgres://u:p@localhost:5432/novus ',
      DB_POOL_SIZE: '7',
      PORT: '8080',
      TRUST_PROXY: '2',
      LOG_LEVEL: 'debug',
      METRICS_TOKEN: 'metrics-token',
      ADMIN_API_TOKEN: 'admin-token',
      TG_BOT_TOKEN: 'tg',
      VK_APP_SECRET: 'vk',
      DESANT_SECRET: 'desant',
      SECOND_GAME_URL: 'https://second.example',
      ALLOW_DEV_AUTH: '1'
    } as NodeJS.ProcessEnv);
    expect(config.databaseUrl).toBe('postgres://u:p@localhost:5432/novus');
    expect(config.dbPoolSize).toBe(7);
    expect(config.port).toBe(8080);
    expect(config.trustProxy).toBe(2);
    expect(config.logLevel).toBe('debug');
    expect(config.metricsToken).toBe('metrics-token');
    expect(config.adminToken).toBe('admin-token');
    expect(config.tgBotToken).toBe('tg');
    expect(config.vkAppSecret).toBe('vk');
    expect(config.desantSecret).toBe('desant');
    expect(config.secondGameUrl).toBe('https://second.example');
    expect(config.allowDevAuth).toBe(true);
  });

  it('production без DATABASE_URL и секретов платформы не стартует', () => {
    const message = errorMessage({ NODE_ENV: 'production' });
    expect(message).toContain('DATABASE_URL');
    expect(message).toContain('TG_BOT_TOKEN');
    expect(message).toContain('VK_APP_SECRET');
  });

  it('production требует DATABASE_URL', () => {
    const message = errorMessage({ NODE_ENV: 'production', TG_BOT_TOKEN: 'bot-token' });
    expect(message).toContain('DATABASE_URL');
  });

  it('production требует хотя бы один секрет платформы', () => {
    const message = errorMessage({ NODE_ENV: 'production', DATABASE_URL: 'postgres://localhost/novus' });
    expect(message).toContain('секрет платформы');
    // Достаточно любого из двух секретов.
    expect(configFromEnv({ NODE_ENV: 'production', DATABASE_URL: 'postgres://localhost/novus', TG_BOT_TOKEN: 'tg' } as NodeJS.ProcessEnv).tgBotToken).toBe('tg');
    expect(configFromEnv({ NODE_ENV: 'production', DATABASE_URL: 'postgres://localhost/novus', VK_APP_SECRET: 'vk' } as NodeJS.ProcessEnv).vkAppSecret).toBe('vk');
  });

  it('нецелые PORT, TRUST_PROXY и DB_POOL_SIZE отклоняются', () => {
    for (const [name, value] of [
      ['PORT', 'abc'],
      ['PORT', '0'],
      ['PORT', '1.5'],
      ['PORT', '70000'],
      ['TRUST_PROXY', '-1'],
      ['TRUST_PROXY', 'x'],
      ['DB_POOL_SIZE', '0'],
      ['DB_POOL_SIZE', 'x']
    ]) {
      const message = errorMessage({ [name]: value });
      expect(message, `${name}=${value}`).toContain(name);
    }
  });

  it('собирает все проблемы конфигурации в одно сообщение', () => {
    const message = errorMessage({ NODE_ENV: 'production', PORT: 'abc' });
    expect(message).toContain('DATABASE_URL');
    expect(message).toContain('PORT');
    expect(message).toContain('секрет платформы');
  });

  it.each([
    [{}, false],
    [{ NODE_ENV: 'development' }, false],
    [{ NODE_ENV: 'test' }, false],
    [{ ALLOW_DEV_AUTH: '1' }, true],
    [{ ALLOW_DEV_AUTH: '1', NODE_ENV: 'development' }, true],
    [{ ALLOW_DEV_AUTH: '1', NODE_ENV: 'test' }, true],
    [{ ALLOW_DEV_AUTH: 'true' }, false],
    [{ ALLOW_DEV_AUTH: '0' }, false],
    [{ ALLOW_DEV_AUTH: '0', NODE_ENV: 'development' }, false],
    [{ ALLOW_DEV_AUTH: '' }, false],
    [{ ALLOW_DEV_AUTH: '1', NODE_ENV: 'production' }, false]
  ] as [Record<string, string>, boolean][])('вход разработчика: %j → %s', (env, expected) => {
    const base: Record<string, string> = env.NODE_ENV === 'production' ? PROD_ENV : {};
    expect(configFromEnv({ ...base, ...env } as NodeJS.ProcessEnv).allowDevAuth).toBe(expected);
  });
});
