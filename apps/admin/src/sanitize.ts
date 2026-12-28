/**
 * Общие помощники приведения ответа сервера к ожидаемому виду.
 * Модуль намеренно без react: его используют и модули данных, и страницы.
 */

/** Число из ответа сервера: нечисловое значение — ноль, чтобы интерфейс не показывал NaN. */
export function toNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Ключ совпадает с членом прототипа («__proto__», «constructor», «toString»):
 * для такого ключа подпись не подставляем — показываем исходный код.
 */
export function isPrototypeKey(key: string): boolean {
  return key in Object.prototype;
}

/**
 * Признак полноты снимка из ответа /api/refresh.
 * Поля full в ответе может не быть (расхождение версий клиента и сервера): тогда вид
 * снимка неизвестен, и утверждать «инкрементально» нельзя.
 */
export function sanitizeFullFlag(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}
