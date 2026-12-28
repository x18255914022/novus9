import { DEPOSIT_WINDOW_MS, MAX_VEINS } from '@novus/shared';
import { ApiError } from '../api';

export function formatNumber(value: number): string {
  if (value >= 10_000) {
    // Порог считается по тому, что игрок увидит: 999 999 не должно превращаться в «1000.0 тыс».
    if (Math.round(value / 100) / 10 >= 1_000) return `${(value / 1_000_000).toFixed(1)} млн`;
    return `${(value / 1_000).toFixed(1)} тыс`;
  }
  return String(Math.floor(value));
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

/** Часы и минуты без секунд: для чипа в HUD, где ширина строки не должна меняться. */
export function formatClock(ms: number): string {
  return formatTime(ms).slice(0, 5);
}

/** Длительность таймеров и контрактов: «2 д 3 ч», «1 ч 12 мин», «15 мин», «42 с». */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(total / 86_400), h = Math.floor((total % 86_400) / 3_600);
  const m = Math.floor((total % 3_600) / 60), s = total % 60;
  if (d > 0) return `${d} д ${h} ч`;
  if (h > 0) return `${h} ч ${m} мин`;
  if (m > 0) return `${m} мин`;
  return `${s} с`;
}

export const COLOR_NAMES = { red: 'красная', blue: 'синяя', green: 'зелёная', black: 'чёрная', rare: 'редкая' } as const;

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

/** Значок уровня: рамка с цветом уровня и римская цифра. */
export function levelBadge(level: number): string {
  return `<span class="lvl lvl-${level}">${ROMAN[level] ?? String(level)}</span>`;
}

const HTML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Экранирует пользовательский текст (имя игрока) перед вставкой в разметку. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => HTML_ENTITIES[ch]);
}

/** Причина отказа по-русски: сервер отвечает короткими кодами без текста для игрока. */
export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    // Отказы радара различаются кодом: игроку важно знать, чего именно не хватает.
    const code = error.data?.error;
    if (code === 'not enough energy') return 'Не хватает энергии на радар';
    if (code === 'max veins') return `Все жилы уже найдены (${MAX_VEINS}) — сначала отработайте их`;
    if (code === 'no free spot') return 'На астероиде нет свободного места для жилы';
    if (error.status === 400) return 'Не хватает ресурсов или действие недоступно';
    if (error.status === 401) return 'Сессия истекла — перезапустите игру';
    if (error.status === 403) return `Окно сдачи закрыто — откроется за ${Math.round(DEPOSIT_WINDOW_MS / 3_600_000)} ч. до ЧВ`;
    if (error.status === 429) return 'Слишком много действий — подождите секунду';
    if (error.status >= 500) return 'Сервер недоступен — попробуйте позже';
  }
  return 'Не удалось выполнить действие — проверьте соединение';
}
