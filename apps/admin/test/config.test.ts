import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { resolveAdminPort } from '../port';
import { configFromEnv } from '../server/config';

/** Каталог приложения дашборда — как его видит сервер при разборе ADMIN_DB_PATH. */
const КАТАЛОГ_ПРИЛОЖЕНИЯ = fileURLToPath(new URL('..', import.meta.url));

/** Наборы переменных, на которых сервер и прокси должны дать один и тот же порт. */
const ENVS: NodeJS.ProcessEnv[] = [
  {},
  { ADMIN_PORT: '4100', PORT: '3000' },
  { PORT: '3000' },
  { ADMIN_PORT: '', PORT: '3000' },
  { ADMIN_PORT: '  ', PORT: '3199' },
  { ADMIN_PORT: 'не число', PORT: '3199' },
  { ADMIN_PORT: '0', PORT: '3199' },
  { ADMIN_PORT: ' 3200 ' },
  { ADMIN_PORT: 'не число' },
  { PORT: '0' },
  { PORT: 'не число' }
];

/**
 * Порт прокси из Vite-конфига при заданных переменных окружения.
 * Конфиг читает окружение при загрузке модуля, поэтому переменные меняются
 * до импорта, а модуль перезагружается.
 */
async function viteProxyTarget(env: { ADMIN_PORT?: string; PORT?: string }): Promise<string> {
  const keys = ['ADMIN_PORT', 'PORT'] as const;
  const saved: Record<string, string | undefined> = {};
  for (const key of keys) {
    saved[key] = process.env[key];
    const value = env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.resetModules();
  try {
    const loaded = (await import('../vite.config')) as {
      default: { server?: { proxy?: Record<string, string> } };
    };
    return loaded.default.server?.proxy?.['/api/'] ?? '';
  } finally {
    for (const key of keys) {
      const value = saved[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

describe('порт дашборда', () => {
  it('ADMIN_PORT важнее PORT: игровой сервер и дашборд живут рядом', () => {
    expect(resolveAdminPort({ ADMIN_PORT: '4100', PORT: '3000' })).toBe(4100);
  });

  it('PORT используется, когда ADMIN_PORT не задан', () => {
    expect(resolveAdminPort({ PORT: '3000' })).toBe(3000);
  });

  it('без переменных порт по умолчанию — 3100', () => {
    expect(resolveAdminPort({})).toBe(3100);
  });

  it('пустая строка считается незаданной: берётся PORT', () => {
    expect(resolveAdminPort({ ADMIN_PORT: '', PORT: '3000' })).toBe(3000);
  });

  it('пробелы вокруг номера не мешают', () => {
    expect(resolveAdminPort({ ADMIN_PORT: ' 3200 ' })).toBe(3200);
  });

  it('нечисловой ADMIN_PORT не ломает выбор: берётся следующий источник', () => {
    expect(resolveAdminPort({ ADMIN_PORT: 'не число', PORT: '3199' })).toBe(3199);
    expect(resolveAdminPort({ ADMIN_PORT: 'не число' })).toBe(3100);
  });

  it('нулевой порт отбрасывается', () => {
    expect(resolveAdminPort({ ADMIN_PORT: '0', PORT: '3199' })).toBe(3199);
    expect(resolveAdminPort({ PORT: '0' })).toBe(3100);
  });

  it('порт прокси Vite следует общему правилу: ADMIN_PORT важнее PORT', async () => {
    expect(await viteProxyTarget({ ADMIN_PORT: '4199', PORT: '3000' })).toBe('http://localhost:4199');
  });

  it('порт прокси Vite следует общему правилу: PORT как запасной', async () => {
    expect(await viteProxyTarget({ PORT: '3199' })).toBe('http://localhost:3199');
  });

  it('порт прокси Vite по умолчанию — 3100', async () => {
    expect(await viteProxyTarget({})).toBe('http://localhost:3100');
  });
});

describe('база-зеркало дашборда', () => {
  it('относительный ADMIN_DB_PATH считается от каталога приложения, а не от рабочего каталога', () => {
    const поУмолчанию = configFromEnv({}).dbPath;
    const изПеременной = configFromEnv({ ADMIN_DB_PATH: 'data/admin.sqlite' }).dbPath;
    // Путь из документации ведёт в тот же файл, что и путь по умолчанию.
    expect(изПеременной).toBe(поУмолчанию);
    expect(isAbsolute(изПеременной)).toBe(true);
    expect(изПеременной.endsWith(join('apps', 'admin', 'data', 'admin.sqlite'))).toBe(true);
  });

  it('путь, начинающийся с каталога приложения, считается от корня репозитория', () => {
    // Прежнее значение из документации не должно вести в apps/admin/apps/admin.
    const изПеременной = configFromEnv({ ADMIN_DB_PATH: 'apps/admin/data/admin.sqlite' }).dbPath;
    expect(изПеременной).toBe(configFromEnv({}).dbPath);
    expect(изПеременной.endsWith(join('apps', 'admin', 'data', 'admin.sqlite'))).toBe(true);
  });

  it('произвольный относительный путь считается от каталога приложения', () => {
    const путь = configFromEnv({ ADMIN_DB_PATH: 'custom/mirror.sqlite' }).dbPath;
    expect(путь.endsWith(join('apps', 'admin', 'custom', 'mirror.sqlite'))).toBe(true);
  });

  it('абсолютный ADMIN_DB_PATH берётся как есть', () => {
    const absolute = resolve(process.cwd(), 'data', 'admin.sqlite');
    expect(configFromEnv({ ADMIN_DB_PATH: absolute }).dbPath).toBe(absolute);
  });

  it('DB_PATH игрового сервера дашборд не читает', () => {
    const config = configFromEnv({ DB_PATH: 'data/novus.sqlite' });
    expect(config.dbPath).not.toBe('data/novus.sqlite');
    expect(config.dbPath.endsWith('admin.sqlite')).toBe(true);
  });

  it('пустой ADMIN_DB_PATH даёт путь по умолчанию', () => {
    expect(configFromEnv({ ADMIN_DB_PATH: '' }).dbPath.endsWith('admin.sqlite')).toBe(true);
    expect(configFromEnv({}).dbPath.endsWith('admin.sqlite')).toBe(true);
  });

  it('база в памяти не резолвится: значение уходит в SQLite как есть', () => {
    expect(configFromEnv({ ADMIN_DB_PATH: ':memory:' }).dbPath).toBe(':memory:');
    expect(configFromEnv({ ADMIN_DB_PATH: 'file::memory:' }).dbPath).toBe('file::memory:');
    expect(configFromEnv({ ADMIN_DB_PATH: 'file::memory:?cache=shared' }).dbPath).toBe('file::memory:?cache=shared');
  });

  it('префикс каталога приложения срезается независимо от регистра', () => {
    const путь = configFromEnv({ ADMIN_DB_PATH: 'Apps/Admin/Data/Admin.sqlite' }).dbPath;
    expect(путь).toBe(resolve(КАТАЛОГ_ПРИЛОЖЕНИЯ, 'Data', 'Admin.sqlite'));
    expect(путь.endsWith(join('Data', 'Admin.sqlite'))).toBe(true);
  });

  it('ровно «apps/admin» распознаётся как каталог приложения', () => {
    expect(configFromEnv({ ADMIN_DB_PATH: 'apps/admin' }).dbPath).toBe(resolve(КАТАЛОГ_ПРИЛОЖЕНИЯ));
    expect(configFromEnv({ ADMIN_DB_PATH: 'Apps/Admin' }).dbPath).toBe(resolve(КАТАЛОГ_ПРИЛОЖЕНИЯ));
  });

  it('UNC-путь берётся как есть: сетевая шара не становится относительным путём', () => {
    // UNC-путь на Windows абсолютный: сервер должен открыть файл на сетевой шаре,
    // а не искать «\\server\\share» внутри каталога приложения.
    const UNC = '\\\\server\\share\\mirror.sqlite';
    expect(configFromEnv({ ADMIN_DB_PATH: UNC }).dbPath).toBe(UNC);
  });

  it('относительный путь с пробелами сохраняет пробелы', () => {
    const путь = configFromEnv({ ADMIN_DB_PATH: 'my data/mirror.sqlite' }).dbPath;
    expect(путь).toBe(join(КАТАЛОГ_ПРИЛОЖЕНИЯ, 'my data', 'mirror.sqlite'));
    expect(isAbsolute(путь)).toBe(true);
  });

  it('относительный путь с обратными слешами считается от каталога приложения', () => {
    const путь = configFromEnv({ ADMIN_DB_PATH: 'data\\mirror.sqlite' }).dbPath;
    expect(путь).toBe(join(КАТАЛОГ_ПРИЛОЖЕНИЯ, 'data', 'mirror.sqlite'));
    expect(isAbsolute(путь)).toBe(true);
  });

  it('префикс каталога приложения срезается при обратных слешах и другом регистре', () => {
    const путь = configFromEnv({ ADMIN_DB_PATH: 'Apps\\Admin\\Data\\Admin.sqlite' }).dbPath;
    expect(путь).toBe(join(КАТАЛОГ_ПРИЛОЖЕНИЯ, 'Data', 'Admin.sqlite'));
  });

  it('префикс каталога приложения срезается при другом регистре и прямых слешах', () => {
    const путь = configFromEnv({ ADMIN_DB_PATH: 'APPS/ADMIN/data/admin.sqlite' }).dbPath;
    expect(путь).toBe(join(КАТАЛОГ_ПРИЛОЖЕНИЯ, 'data', 'admin.sqlite'));
  });
});
