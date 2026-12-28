import { ASTEROID_BIG_SCALE, ASTEROID_FRAME_FLATTEN } from '../asteroid';
import type { FreeArea } from '../ui/layout';

/** Геометрия поля: размеры окна и положение тела. */
export interface MineGeometry {
  width: number;
  height: number;
  veinRadius: number;
  radius: number;
  centerX: number;
  centerY: number;
}

/**
 * Запас между центром активной жилы и краем HUD: тап по центру жилы не должен
 * упираться в чипы сверху или панель квоты снизу.
 */
export const VEIN_HUD_PAD = 4;

/** Допуск плавающей точки: края свободной области приходят из getBoundingClientRect. */
const EPS = 1e-9;

/**
 * Новая геометрия поля под свободную область: размеры окна, радиус жилы и
 * положение тела. Голограмма занимает по вертикали R * ASTEROID_FRAME_FLATTEN
 * (сплющенное изображение), поэтому радиус считается с запасом и не опускается
 * ниже 0.2 ширины.
 *
 * Центр тела — середина свободной области: голограмма симметрична по вертикали,
 * а конус света уходит вниз под панель квоты.
 */
export function computeMineGeometry(width: number, height: number, area: FreeArea): MineGeometry {
  const { top, bottom } = area;
  const half = (bottom - top) / 2;
  const veinRadius = width * 0.045;
  const radius = Math.max(
    width * 0.2,
    Math.min(width * 0.36, (half - veinRadius * ASTEROID_BIG_SCALE - 6) / ASTEROID_FRAME_FLATTEN)
  );
  return {
    width,
    height,
    veinRadius,
    radius,
    centerX: width / 2,
    centerY: (top + bottom) / 2
  };
}

/** Что делать с раскладкой, когда HUD изменил высоту, а окно — нет. */
export type HudLayout =
  | { kind: 'keep' }
  | { kind: 'nudge'; centerY: number }
  | { kind: 'recompute' };

/**
 * Решение по раскладке при изменении одного только HUD (подсказка погасла,
 * появились «Принять бур» или «Хранилище полно»).
 *
 * Пересобирать поле целиком из-за контента HUD нельзя: жилы уезжают из-под
 * пальца, и тап по привычной точке промахивается. Поэтому:
 * - активные жилы в свободной области — поле не трогаем (панель стала ниже);
 * - HUD накрыл жилу — сдвигаем поле ровно на нахлёст, радиус и масштаб прежние;
 * - сдвигом не уместиться (полоса уже размаха жил) — считаем раскладку заново.
 *
 * @param veinYs вертикали центров активных жил в текущей геометрии
 */
export function layoutForHud(
  current: MineGeometry,
  area: FreeArea,
  veinYs: readonly number[],
  pad = VEIN_HUD_PAD
): HudLayout {
  if (veinYs.length === 0) return { kind: 'keep' };
  const top = area.top + pad;
  const bottom = area.bottom - pad;
  const minY = Math.min(...veinYs);
  const maxY = Math.max(...veinYs);
  if (minY >= top - EPS && maxY <= bottom + EPS) return { kind: 'keep' };
  const shift = maxY > bottom ? bottom - maxY : top - minY;
  const fits = minY + shift >= top - EPS && maxY + shift <= bottom + EPS;
  const centerY = current.centerY + shift;
  if (!fits || !Number.isFinite(centerY)) return { kind: 'recompute' };
  return { kind: 'nudge', centerY };
}
