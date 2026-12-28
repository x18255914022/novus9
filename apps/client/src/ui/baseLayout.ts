/**
 * Раскладка сцены базы: канвас ровно по высоте изометрического участка.
 *
 * Раньше канвас растягивался на calc(100dvh - 290px), а сама сцена рисовалась
 * в верхней части — между базой и карточкой строения оставалась пустая полоса.
 * Теперь ширина задаёт размер плитки, а высота собирается из содержимого:
 * верхний запас, рельеф, толщина плиты и нижний запас.
 */

/** Верхний запас: звёздное поле и место под подпись выбранного здания. */
export const BASE_SCENE_TOP_PAD = 22;
/** Нижний запас под тенью плиты. */
export const BASE_SCENE_BOTTOM_PAD = 14;
/** Толщина плиты породы (drawTerrain: dy = 30). */
export const BASE_SCENE_SLAB = 30;
/** Пределы размера ромба участка. */
export const BASE_SCENE_MIN_TILE = 64;
export const BASE_SCENE_MAX_TILE = 112;
/** Рельеф выступает от центра не больше чем на 2.05·tileH·1.1 (jitter ≤ 1.1). */
const TERRAIN_HALF_Y_PER_TILE = (2.05 / 2) * 1.1;
/** Горизонтальный выступ рельефа: rx = 1.62·tileW, jitter ≤ 1.1 (факт ≤ 1.68). */
const TERRAIN_HALF_X_PER_TILE = 1.7;

export interface BaseSceneLayout {
  width: number;
  height: number;
  tileW: number;
  tileH: number;
  gridTop: number;
}

/**
 * Геометрия сцены под ширину канваса: плитка вписывается по ширине с полем 5 px
 * на сторону, высота — ровно под содержимое без пустой полосы снизу.
 */
export function baseSceneLayout(width: number): BaseSceneLayout {
  const w = Math.max(1, width);
  const tileW = Math.max(
    BASE_SCENE_MIN_TILE,
    Math.min(BASE_SCENE_MAX_TILE, (w - 10) / (2 * TERRAIN_HALF_X_PER_TILE))
  );
  const tileH = tileW / 2;
  // Центр рельефа — gridTop + tileH; верхний край рельефа = gridTop + tileH - halfY.
  const gridTop = BASE_SCENE_TOP_PAD + TERRAIN_HALF_Y_PER_TILE * tileW - tileH;
  const bottom = gridTop + tileH + TERRAIN_HALF_Y_PER_TILE * tileW + BASE_SCENE_SLAB + BASE_SCENE_BOTTOM_PAD;
  return { width: w, height: Math.ceil(bottom), tileW, tileH, gridTop };
}
