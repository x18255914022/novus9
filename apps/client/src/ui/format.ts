export function formatNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} млн`;
  if (value >= 10_000) return `${(value / 1_000).toFixed(1)} тыс`;
  return String(Math.floor(value));
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

export const COLOR_NAMES = { red: 'красная', blue: 'синяя', green: 'зелёная', black: 'чёрная', rare: 'редкая' } as const;

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

/** Значок уровня: рамка с цветом уровня и римская цифра. */
export function levelBadge(level: number): string {
  return `<span class="lvl lvl-${level}">${ROMAN[level] ?? String(level)}</span>`;
}
