/** Узел астероида: место, где может стоять жила. Координаты — доли радиуса. */
export interface AsteroidNode {
  x: number;
  y: number;
}

/** Кратер: вмятина на верхней грани астероида. */
export interface AsteroidCrater {
  x: number;
  y: number;
  /** Горизонтальная полуось кратера в долях радиуса астероида. */
  r: number;
  /** Вертикальная полуось в координатах формы; по умолчанию равна r. */
  ry?: number;
}

/**
 * Область месторождения: часть тела, тяготеющая к узлу с номером spot.
 * Граница — ячейка Вороного по узлам, обрезанная контуром астероида.
 */
export interface AsteroidRegion {
  /** Номер узла (spot) — тот же индекс, что у жилы на сервере. */
  spot: number;
  /** Вершины области в координатах формы (доли радиуса астероида). */
  points: AsteroidNode[];
}

/** Форма астероида: всё, что нужно, чтобы нарисовать тело и расставить жилы. */
export interface AsteroidShape {
  seed: number;
  /** Контур тела: угол и радиус вершины. */
  outline: { angle: number; radius: number }[];
  craters: AsteroidCrater[];
  nodes: AsteroidNode[];
  /** Области месторождений: по одной на узел, в том же порядке. */
  regions: AsteroidRegion[];
  /** Высота рельефа в точке верхней грани: значение от -1 до 1. */
  heightAt(x: number, y: number): number;
}
