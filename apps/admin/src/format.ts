/** Число с разделителями: 12345 → «12 345». */
export function num(value: number): string {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value);
}

/** Короткая дата из ISO-строки: «2026-12-12» → «12.12.2026». */
export function shortDate(value: string): string {
  const [year, month, day] = value.split('-');
  if (!year || !month || !day) return value;
  return `${day}.${month}.${year}`;
}

/** Процент от целого: 12 из 100 → «12%». */
export function percent(value: number, total: number): string {
  if (total <= 0) return '0%';
  return `${Math.round((value / total) * 100)}%`;
}

/** Дата из миллисекунд в формате «15.01.2026». */
export function date(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString('ru-RU');
}

/** Дата и время из миллисекунд: «15.01.2026, 12:00». */
export function dateTime(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString('ru-RU');
}

/** «3 дня назад» — короткая подпись для дат в прошлом. */
export function ago(ms: number, now = Date.now()): string {
  if (!ms) return '—';
  const minutes = Math.floor((now - ms) / 60_000);
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  return `${days} дн назад`;
}

/** Склонение существительного: 1 игрок, 2 игрока, 5 игроков. */
export function plural(count: number, one: string, few: string, many: string): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}
