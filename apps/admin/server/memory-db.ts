/**
 * База дашборда в памяти: значение из ADMIN_DB_PATH уходит в SQLite как есть.
 *
 * Драйвер better-sqlite3 не включает разбор URI-имён (флаг SQLITE_OPEN_URI не задан),
 * поэтому SQLite понимает только «:memory:», а «file::memory:…» открылся бы как имя
 * файла — на Windows такое имя запрещено.
 */

/** Значение задаёт базу в памяти: «:memory:» или «file::memory:» с параметрами. */
export function isMemoryDbPath(value: string): boolean {
  const lower = value.trim().toLowerCase();
  if (lower === ':memory:') return true;
  // URI-форма анонимной базы в памяти: «file::memory:» с необязательными параметрами.
  return lower === 'file::memory:' || lower.startsWith('file::memory:?');
}
