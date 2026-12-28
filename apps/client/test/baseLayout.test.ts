import { describe, expect, it } from 'vitest';
import {
  BASE_SCENE_BOTTOM_PAD,
  BASE_SCENE_MAX_TILE,
  BASE_SCENE_MIN_TILE,
  BASE_SCENE_SLAB,
  BASE_SCENE_TOP_PAD,
  baseSceneLayout
} from '../src/ui/baseLayout';

const HALF_Y = (2.05 / 2) * 1.1;

/** Верхний/нижний край рельефа относительно канваса: не должен вылезать за поля. */
const extent = (l: ReturnType<typeof baseSceneLayout>) => ({
  top: l.gridTop + l.tileH - HALF_Y * l.tileW,
  bottom: l.gridTop + l.tileH + HALF_Y * l.tileW + BASE_SCENE_SLAB
});

describe('baseSceneLayout', () => {
  it('360×640 (канвас 328): плитка вписана по ширине, высота без пустоты снизу', () => {
    const l = baseSceneLayout(328);
    expect(l.tileW).toBeCloseTo((328 - 10) / 3.4, 5);
    expect(l.tileW).toBeGreaterThan(90);
    // Горизонтальный выступ (факт ≤ 1.68·tileW) оставляет поле по бокам.
    expect(1.7 * l.tileW).toBeLessThanOrEqual(328 / 2 - 5 + 1e-9);
    const e = extent(l);
    expect(e.top).toBeGreaterThanOrEqual(BASE_SCENE_TOP_PAD - 1e-9);
    expect(e.bottom + BASE_SCENE_BOTTOM_PAD).toBeLessThanOrEqual(l.height);
    expect(l.height - e.bottom).toBeLessThan(1 + BASE_SCENE_BOTTOM_PAD);
    // Канвас стал компактным: пустой полосы в ~100 px, как раньше, нет.
    expect(l.height).toBeLessThan(300);
  });

  it('430×932 (канвас 398): плитка упирается в максимум, высота не растёт от экрана', () => {
    const l = baseSceneLayout(398);
    expect(l.tileW).toBe(BASE_SCENE_MAX_TILE);
    expect(1.7 * l.tileW).toBeLessThan(398 / 2);
    const e = extent(l);
    expect(e.top).toBeGreaterThanOrEqual(BASE_SCENE_TOP_PAD - 1e-9);
    expect(l.height - e.bottom).toBeGreaterThanOrEqual(BASE_SCENE_BOTTOM_PAD);
    expect(l.height - e.bottom).toBeLessThan(BASE_SCENE_BOTTOM_PAD + 1);
    expect(l.height).toBeLessThan(340);
  });

  it('320×568 (канвас 288): плитка меньше, высота пропорциональна ширине', () => {
    const l = baseSceneLayout(288);
    expect(l.tileW).toBeCloseTo((288 - 10) / 3.4, 5);
    expect(l.tileW).toBeGreaterThan(BASE_SCENE_MIN_TILE);
    const e = extent(l);
    expect(e.top).toBeGreaterThanOrEqual(BASE_SCENE_TOP_PAD - 1e-9);
    expect(l.height - e.bottom).toBeGreaterThanOrEqual(BASE_SCENE_BOTTOM_PAD);
    expect(l.height - e.bottom).toBeLessThan(BASE_SCENE_BOTTOM_PAD + 1);
  });

  it('узкий канвас: плитка не меньше минимума', () => {
    const l = baseSceneLayout(160);
    expect(l.tileW).toBe(BASE_SCENE_MIN_TILE);
    expect(l.tileH).toBe(BASE_SCENE_MIN_TILE / 2);
  });

  it('высота монотонно растёт с шириной и не зависит от высоты окна', () => {
    const widths = [200, 288, 328, 360, 398, 520];
    const heights = widths.map((w) => baseSceneLayout(w).height);
    for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeGreaterThanOrEqual(heights[i - 1]);
    expect(baseSceneLayout(328)).toEqual(baseSceneLayout(328));
  });
});
