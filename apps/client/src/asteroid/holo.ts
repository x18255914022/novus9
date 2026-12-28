import { ASTEROID_ART, type AsteroidShape } from '@novus/shared';
import type { AsteroidView, Point } from './body';
import { ASTEROID_SQUASH } from './tuning';

/** Ключ текстуры и адрес изображения астероида в public клиента. */
export const ASTEROID_ART_KEY = 'asteroid-holo';
export const ASTEROID_ART_URL = '/asteroid/asteroid.webp';

/** Видимая часть астероида: тело-голограмма и области месторождений. */
export interface AsteroidHoloView extends AsteroidView {
  /** Области месторождений в экранных координатах: по одной на узел. */
  regions: Point[][];
}

/**
 * Проекция формы в экранные координаты: голограмма сплющена по вертикали,
 * узлы, кратеры и области переезжают вместе с телом.
 *
 * Порядок узлов не меняется: индекс в массиве — это номер жилы на сервере.
 */
export function holoView(shape: AsteroidShape, cx: number, cy: number, radius: number): AsteroidHoloView {
  const project = (x: number, y: number): Point => ({ x: cx + x * radius, y: cy + y * radius * ASTEROID_SQUASH });
  return {
    center: { x: cx, y: cy },
    outline: shape.outline.map((point) => project(Math.cos(point.angle) * point.radius, Math.sin(point.angle) * point.radius)),
    nodes: shape.nodes.map((node) => project(node.x, node.y)),
    craters: shape.craters.map((crater) => {
      const point = project(crater.x, crater.y);
      return { x: point.x, y: point.y, rx: crater.r * radius, ry: (crater.ry ?? crater.r) * radius * ASTEROID_SQUASH };
    }),
    regions: shape.regions.map((region) => region.points.map((point) => project(point.x, point.y)))
  };
}

/** Прямоугольник под изображение: тело радиуса radius с центром в (cx, cy). */
export function asteroidArtRect(cx: number, cy: number, radius: number): { x: number; y: number; width: number; height: number } {
  const width = radius / ASTEROID_ART.radius;
  const height = width * ASTEROID_SQUASH;
  return {
    x: cx - ASTEROID_ART.cx * width,
    y: cy - ASTEROID_ART.cy * height,
    width,
    height
  };
}
