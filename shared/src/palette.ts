import type { FactionId, OreColor, OreLevel } from './types';

/**
 * Единый источник цветов. CSS читает эти значения как `:root`-переменные в
 * apps/client/src/styles.css, канвас — как числа. Любая правка цвета делается здесь,
 * равенство CSS и палитры проверяет apps/client/test/design-system.test.ts.
 *
 * Оформление — «Sci-Fi Терминал» из deliverables/last/prototype: обсидиановый фон,
 * стальные поверхности, тактический циан и кибер-золото.
 */
export const UI_COLORS = {
  primary: '#3CA7D6',
  'on-primary': '#0B121B',
  'primary-pressed': '#1B5575',
  canvas: '#0C131D',
  surface: '#172333',
  letterbox: '#070C13',
  hairline: '#313F51',
  ink: '#EDF3FA',
  muted: '#8FA4BC',
  subtle: '#A3B8CE',
  warning: '#D98A3C',
  success: '#3CC68A',
  'success-surface': '#12281C',
  'success-ink': '#D6FFE6',
  danger: '#D15A52',
  'danger-surface': '#2A1420',
  'danger-border': '#FF8A93',
  'danger-ink': '#FFD9DD'
} as const;

export type UiColorName = keyof typeof UI_COLORS;

/**
 * Имена переменных, под которыми цвета уходят в CSS.
 *
 * Статусы (`--success`, `--warn`, `--danger`) намеренно отделены от цветов руды
 * (`--green`, `--rare`, `--red`): раньше это были одни и те же переменные, и
 * «успех» был неотличим от зелёной руды.
 */
export const CSS_VARIABLES: Record<UiColorName, string> = {
  primary: '--accent',
  'on-primary': '--on-accent',
  'primary-pressed': '--accent-pressed',
  canvas: '--bg',
  surface: '--panel',
  letterbox: '--letterbox',
  hairline: '--line',
  ink: '--text',
  muted: '--dim',
  subtle: '--why',
  warning: '--warn',
  success: '--success',
  'success-surface': '--success-surface',
  'success-ink': '--success-ink',
  danger: '--danger',
  'danger-surface': '--danger-surface',
  'danger-border': '--danger-border',
  'danger-ink': '--danger-ink'
};

/**
 * Токены «Sci-Fi Терминала», которых нет в базовой палитре: дополнительные поверхности,
 * акценты, градиенты CTA и полупрозрачные контуры.
 *
 * Полупрозрачные варианты записаны восьмизначным hex прямо в `:root` — иначе они
 * выпали бы из-под проверки «каждый цвет в :root зарегистрирован в палитре».
 */
export const TERMINAL_HEX = {
  'surface-steel-hi': '#1D2D42',
  'surface-recessed': '#0F1824',
  'surface-dock': '#0E1622',
  'pill-dark': '#162334',
  'tile-indigo': '#1B2C42',
  'accent-cyan-hi': '#66C4EC',
  'accent-cyan-deep': '#1B5575',
  'accent-gold': '#C89D54',
  'accent-gold-hi': '#E6C37E',
  'accent-gold-deep': '#8C682B',
  'accent-purple': '#7C5CE0',
  'accent-purple-hi': '#A288F2',
  'cta-gold-a': '#D8AF63',
  'cta-gold-b': '#A87D36',
  'asteroid-body': '#23344A',
  'asteroid-shade': '#16232F',
  'line-soft': '#3CA7D63D',
  'line-mid': '#3CA7D675',
  'line-strong': '#66C4ECD9',
  'line-inner': '#EDF3FA12',
  'line-neutral': '#8FA4BC38',
  'panel-glass': '#172333C7',
  'panel-hud': '#0F1824E0',
  'art-veil': '#0C131DB8',
  'art-veil-soft': '#0C131D73',
  'tag-hot': '#B84C82',
  'tag-limited': '#2C6799'
} as const;

export type TerminalTokenName = keyof typeof TERMINAL_HEX;

/** Имена переменных, под которыми терминальные токены уходят в CSS. */
export const TERMINAL_CSS_VARIABLES: Record<TerminalTokenName, string> = Object.fromEntries(
  Object.keys(TERMINAL_HEX).map((name) => [name, `--${name}`])
) as Record<TerminalTokenName, string>;

/**
 * Цвета руды для подписей добычи на канвасе. Иконки в DOM — отдельные PNG, текстовую
 * подпись руды ими не подменять. `black` намеренно светлее `muted`: иначе подпись
 * «чёрной» руды совпадала бы с цветом служебного текста интерфейса.
 */
export const ORE_HEX: Record<OreColor, string> = {
  red: '#E85D55',
  blue: '#3CA7D6',
  green: '#3CC68A',
  black: '#B8CADF',
  rare: '#E6B85C'
};

/** Обводка карточки и значка уровня. Палитра не повторяет цвета руды. */
export const LEVEL_HEX: Record<OreLevel, string> = { 1: '#6E829C', 2: '#66C4EC', 3: '#7C5CE0', 4: '#C89D54', 5: '#D98A3C' };

const hexToRgb = (hex: string): number => Number.parseInt(hex.slice(1), 16);

/** Переменные, под которыми цвета руды объявлены в CSS. */
export const ORE_CSS_VARIABLES: Record<OreColor, string> = {
  red: '--red',
  blue: '--blue',
  green: '--green',
  black: '--black',
  rare: '--rare'
};

/** Переменные уровней в CSS: `--lvl-N`. */
export const LEVEL_CSS_VARIABLES: Record<OreLevel, string> = { 1: '--lvl-1', 2: '--lvl-2', 3: '--lvl-3', 4: '--lvl-4', 5: '--lvl-5' };

export const CANVAS_COLORS = {
  primary: hexToRgb(UI_COLORS.primary),
  canvas: hexToRgb(UI_COLORS.canvas),
  /** Светлые чернила: линии поверх яркой голограммы читаются только на контрасте. */
  ink: hexToRgb(UI_COLORS.ink),
  /** Мега-жила всегда золотая и лежит поверх обычных жил. */
  megaVein: hexToRgb(ORE_HEX.rare),
  /** Тон астероида: берётся из палитры, чтобы совпадать с поверхностями интерфейса. */
  veinFill: hexToRgb(TERMINAL_HEX['surface-recessed']),
  asteroidBody: hexToRgb(TERMINAL_HEX['asteroid-body']),
  asteroidShade: hexToRgb(TERMINAL_HEX['asteroid-shade']),
  asteroidRim: hexToRgb(UI_COLORS.primary)
} as const;

/** Числовые цвета руды для фигур на канвасе: те же значения, что в `ORE_HEX`. */
export const ORE_RGB = Object.fromEntries(Object.entries(ORE_HEX).map(([color, hex]) => [color, hexToRgb(hex)])) as Record<OreColor, number>;

/**
 * Фракционная тема в стиле оригинальной RF Online: основной цвет, светлый акцент
 * для эмблем и заголовков и тёмный тон для подложек. Базовые цвета совпадают с
 * цветами руды фракции и её фоновым артом base-{faction}.png; семантические красный
 * и зелёный (ошибка/успех) живут отдельно в UI_COLORS и с фракциями не смешиваются.
 */
export const FACTION_HEX = {
  'faction-crystal': '#E85D55',
  'faction-crystal-hi': '#FFA596',
  'faction-crystal-deep': '#5A1C18',
  'faction-vortex': '#3CA7D6',
  'faction-vortex-hi': '#9BDCF5',
  'faction-vortex-deep': '#123C58',
  'faction-shadow': '#3CC68A',
  'faction-shadow-hi': '#93EFC3',
  'faction-shadow-deep': '#145039'
} as const;

export type FactionTokenName = keyof typeof FACTION_HEX;

/** Имена переменных, под которыми фракционные токены уходят в CSS. */
export const FACTION_CSS_VARIABLES: Record<FactionTokenName, string> = Object.fromEntries(
  Object.keys(FACTION_HEX).map((name) => [name, `--${name}`])
) as Record<FactionTokenName, string>;

/**
 * Числовые цвета фракций для канваса: базовый тон FACTION_HEX. Несут идентичность
 * на канвасе шахты, где красный и зелёный свободны от семантики DOM.
 */
export const FACTION_RGB: Record<FactionId, number> = {
  crystal: hexToRgb(FACTION_HEX['faction-crystal']),
  vortex: hexToRgb(FACTION_HEX['faction-vortex']),
  shadow: hexToRgb(FACTION_HEX['faction-shadow'])
};

/** Осветление или затемнение цвета: k > 0 — к белому, k < 0 — к чёрному. */
export function shadeHex(hex: string, k: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  const target = k >= 0 ? 255 : 0;
  const amount = Math.abs(k);
  const parts = [r, g, b].map((channel) => Math.round(channel + (target - channel) * amount));
  return `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

/** Полупрозрачный цвет для канваса: CSS-переменные тут не работают. */
export function rgbaHex(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}
