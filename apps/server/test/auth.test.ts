import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { authenticate, verifyTelegram, verifyVk } from '../src/auth';
import { configFromEnv, type ServerConfig } from '../src/config';
import { openDb } from '../src/db';

const config: ServerConfig = { tgBotToken: 'bot-token', vkAppSecret: 'vk-secret', desantSecret: 'desant', secondGameUrl: '', allowDevAuth: true };
/** Момент запуска в параметрах тестов (auth_date = vk_ts = 1700000000 с). */
const NOW = 1_700_000_000_000;

function telegramInitData(botToken: string, user: object, authDate = 1700000000): string {
  const fields = new URLSearchParams({ auth_date: String(authDate), query_id: 'q1', user: JSON.stringify(user) });
  const dataCheck = [...fields.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secret).update(dataCheck).digest('hex');
  fields.set('hash', hash);
  return fields.toString();
}

describe('telegram', () => {
  it('принимает корректную подпись', () => {
    const initData = telegramInitData(config.tgBotToken, { id: 42, first_name: 'Иван', last_name: 'Петров' });
    expect(verifyTelegram(initData, config.tgBotToken, NOW)).toEqual({ id: '42', name: 'Иван Петров' });
  });

  it('отклоняет чужую подпись', () => {
    const initData = telegramInitData('other-token', { id: 42, first_name: 'Иван' });
    expect(verifyTelegram(initData, config.tgBotToken, NOW)).toBeNull();
  });

  it('отклоняет устаревшие параметры запуска', () => {
    const initData = telegramInitData(config.tgBotToken, { id: 42, first_name: 'Иван' });
    expect(verifyTelegram(initData, config.tgBotToken, NOW + 25 * 3600 * 1000)).toBeNull();
  });
});

describe('vk', () => {
  it('принимает корректную подпись', () => {
    const params = new URLSearchParams({ vk_app_id: '51800000', vk_is_app_user: '1', vk_language: 'ru', vk_user_id: '777', vk_ts: '1700000000' });
    const query = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    const sign = createHmac('sha256', config.vkAppSecret).update(query).digest('base64url');
    params.set('sign', sign);
    expect(verifyVk(params, config.vkAppSecret, NOW)).toEqual({ id: '777', name: 'Игрок 777' });
  });

  it('берёт ник из подписанных vk_first_name и vk_last_name', () => {
    const params = new URLSearchParams({
      vk_app_id: '51800000',
      vk_first_name: 'Иван',
      vk_last_name: 'Петров',
      vk_user_id: '777',
      vk_ts: '1700000000'
    });
    const query = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    params.set('sign', createHmac('sha256', config.vkAppSecret).update(query).digest('base64url'));
    expect(verifyVk(params, config.vkAppSecret, NOW)).toEqual({ id: '777', name: 'Иван Петров' });
  });

  it('без имени в параметрах остаётся «Игрок <id>»', () => {
    const params = new URLSearchParams({ vk_app_id: '1', vk_first_name: ' ', vk_user_id: '777', vk_ts: '1700000000' });
    const query = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    params.set('sign', createHmac('sha256', config.vkAppSecret).update(query).digest('base64url'));
    expect(verifyVk(params, config.vkAppSecret, NOW)?.name).toBe('Игрок 777');
  });

  it('отклоняет подпись с чужим секретом', () => {
    const params = new URLSearchParams({ vk_app_id: '1', vk_user_id: '5' });
    params.set('sign', createHmac('sha256', 'wrong').update('vk_app_id=1&vk_user_id=5').digest('base64url'));
    expect(verifyVk(params, config.vkAppSecret, NOW)).toBeNull();
  });

  it('отклоняет устаревшие параметры запуска', () => {
    const params = new URLSearchParams({ vk_app_id: '51800000', vk_user_id: '777', vk_ts: '1700000000' });
    const query = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    params.set('sign', createHmac('sha256', config.vkAppSecret).update(query).digest('base64url'));
    expect(verifyVk(params, config.vkAppSecret, NOW + 25 * 3600 * 1000)).toBeNull();
  });
});

describe('вход', () => {
  it('создаёт игрока при первом входе и выдаёт токен', () => {
    const db = openDb(':memory:');
    const first = authenticate(db, config, { platform: 'dev', devUid: 'dev-1', name: 'Разраб', faction: 'crystal' }, 0);
    expect(first.isNew).toBe(true);
    expect(first.state.faction).toBe('crystal');
    const second = authenticate(db, config, { platform: 'dev', devUid: 'dev-1', name: 'Разраб', faction: 'vortex' }, 0);
    expect(second.isNew).toBe(false);
    expect(second.state.id).toBe(first.state.id);
    expect(second.state.faction).toBe('crystal');
  });

  it('при выключенном входе разработчика вход отклоняется', () => {
    const db = openDb(':memory:');
    const locked: ServerConfig = { ...config, allowDevAuth: false };
    expect(() => authenticate(db, locked, { platform: 'dev', devUid: 'dev-1', name: 'Разраб', faction: 'crystal' }, 0)).toThrow('unauthorized');
  });

  it('неизвестная фракция отклоняется', () => {
    const db = openDb(':memory:');
    expect(() => authenticate(db, config, { platform: 'dev', devUid: 'dev-2', name: 'Разраб', faction: 'hacked' as any }, 0)).toThrow('invalid faction');
  });
});

describe('конфигурация', () => {
  it.each([
    [{}, true],
    [{ NODE_ENV: 'development' }, true],
    [{ NODE_ENV: 'test' }, true],
    [{ NODE_ENV: 'production' }, false],
    [{ ALLOW_DEV_AUTH: '1' }, true],
    [{ ALLOW_DEV_AUTH: '1', NODE_ENV: 'production' }, true],
    [{ ALLOW_DEV_AUTH: 'true' }, false],
    [{ ALLOW_DEV_AUTH: '0' }, false],
    [{ ALLOW_DEV_AUTH: '0', NODE_ENV: 'development' }, false],
    [{ ALLOW_DEV_AUTH: '' }, true]
  ] as [Record<string, string>, boolean][])('вход разработчика: %j → %s', (env, expected) => {
    expect(configFromEnv(env as NodeJS.ProcessEnv).allowDevAuth).toBe(expected);
  });
});
