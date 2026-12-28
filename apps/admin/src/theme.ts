import { LEVEL_HEX, ORE_HEX, UI_COLORS } from '@novus/shared';

/** Цвета руды и уровней берём из палитры игры. */
export const ORE_COLORS = ORE_HEX;
export const LEVEL_COLORS = LEVEL_HEX;

/**
 * Цвета графиков: значения палитры игры. Recharts пишет цвет в SVG-атрибут,
 * поэтому здесь нужны конкретные значения — «var(--…)» в атрибуте не разрешается.
 */
export const CHART_COLORS = {
  primary: UI_COLORS.primary,
  success: UI_COLORS.success,
  warning: UI_COLORS.warning,
  ink: UI_COLORS.ink,
  muted: UI_COLORS.muted,
  grid: UI_COLORS.hairline,
  surface: UI_COLORS.surface
} as const;

/** Переносит палитру игры в CSS-переменные документа: тема дашборда совпадает с игрой. */
export function applyTheme(): void {
  const root = document.documentElement;
  const tokens: Record<string, string> = {
    accent: UI_COLORS.primary,
    ink: UI_COLORS.ink,
    muted: UI_COLORS.muted,
    surface: UI_COLORS.surface,
    bg: UI_COLORS.canvas,
    line: UI_COLORS.hairline,
    success: UI_COLORS.success,
    warning: UI_COLORS.warning,
    danger: UI_COLORS.danger,
    rare: ORE_HEX.rare
  };
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(`--${name}`, value);
  for (const [color, hex] of Object.entries(ORE_HEX)) root.style.setProperty(`--ore-${color}`, hex);
  for (const [level, hex] of Object.entries(LEVEL_HEX)) root.style.setProperty(`--lvl-${level}`, hex);
}
