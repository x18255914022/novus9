import { describe, expect, it } from 'vitest';
import { configFromEnv } from '../server/config';
import { openDb } from '../server/db';

describe('база-зеркало', () => {
  it('создаёт все таблицы', () => {
    const db = openDb(':memory:');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    const names = tables.map((table) => table.name);
    expect(names).toContain('mirror_players');
    expect(names).toContain('player_daily');
    expect(names).toContain('daily_faction');
    expect(names).toContain('daily_overview');
    expect(names).toContain('game_state');
    expect(names).toContain('sync_state');
  });

  it('в player_daily есть признак базовой строки', () => {
    const db = openDb(':memory:');
    const columns = db.pragma('table_info(player_daily)') as { name: string }[];
    expect(columns.map((column) => column.name)).toContain('baseline');
  });

  it('повторное открытие не падает', () => {
    expect(() => openDb(':memory:')).not.toThrow();
  });

  it('путь базы в памяти из окружения открывает рабочую базу', () => {
    const db = openDb(configFromEnv({ ADMIN_DB_PATH: ':memory:' }).dbPath);
    const таблицы = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    expect(таблицы.map((таблица) => таблица.name)).toContain('mirror_players');
    db.close();
  });

  it('URI-форма базы в памяти открывает базу в памяти, а не файл', () => {
    const db = openDb('file::memory:');
    const файлы = db.prepare('PRAGMA database_list').all() as { file: string }[];
    // Пустое имя файла — база в памяти.
    expect(файлы[0]?.file).toBe('');
    db.close();
  });
});
