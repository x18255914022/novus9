import { describe, expect, it } from 'vitest';
import { ASTEROID_ART, asteroidSeed, asteroidShape } from '@novus/shared';
import {
  asteroidArtRect,
  coreRadius,
  haloRadius,
  holoView,
  megaCoreRadius,
  megaGeometry,
  megaHitRadius,
  minNodeDistance,
  neighbourCoreBound,
  nodeNeighbourDistance,
  veinHitRadius,
  ASTEROID_BIG_SCALE,
  ASTEROID_CORE_RATIO,
  ASTEROID_MEGA_PULSE_MAX,
  ASTEROID_MEGA_PULSE_MIN,
  ASTEROID_NODE_MIN_SCREEN,
  ASTEROID_SQUASH,
  type AsteroidHoloView
} from '../src/asteroid';

/** Раскладка экрана шахты: ширина окна, радиус тела и радиус жилы. */
interface Layout {
  name: string;
  width: number;
  radius: number;
}

/**
 * Две раскладки: обычный телефон и компактная (ландшафт), где радиус тела
 * зажат полем, а места на теле теснее.
 */
const LAYOUTS: Layout[] = [
  { name: 'обычная', width: 428, radius: 154 },
  { name: 'компактная', width: 932, radius: 186.4 }
];

/** Радиус жилы по ширине окна. */
const veinRadiusOf = (layout: Layout): number => layout.width * 0.045;

/** Проекция формы астероида в раскладке: форма голограммы одна на всех. */
const viewOf = (layout: Layout): AsteroidHoloView => holoView(asteroidShape(asteroidSeed('player-1')), 0, 0, layout.radius);

/** Расстояние между узлами. */
const distanceBetween = (view: AsteroidHoloView, a: number, b: number): number =>
  Math.hypot(view.nodes[a].x - view.nodes[b].x, view.nodes[a].y - view.nodes[b].y);

/** Ближайший сосед узла. */
function nearestNeighbour(view: AsteroidHoloView, index: number): number {
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < view.nodes.length; i++) {
    if (i === index) continue;
    const distance = distanceBetween(view, index, i);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/** Точка внутри многоугольника: алгоритм чётного числа пересечений. */
function insidePolygon(polygon: { x: number; y: number }[], point: { x: number; y: number }): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

describe('проекция голограммы', () => {
  it('узлы, кратеры, контур и области переносятся в экранные координаты', () => {
    const shape = asteroidShape(asteroidSeed('p1'));
    const view = holoView(shape, 100, 100, 50);
    expect(view.nodes).toHaveLength(shape.nodes.length);
    expect(view.outline).toHaveLength(shape.outline.length);
    expect(view.craters).toHaveLength(shape.craters.length);
    expect(view.regions).toHaveLength(shape.regions.length);
    shape.regions.forEach((region, index) => expect(view.regions[index]).toHaveLength(region.points.length));
    // Узел правее центра стоит правее него в экранных координатах.
    const index = shape.nodes.findIndex((node) => node.x > 0);
    expect(view.nodes[index].x).toBeGreaterThan(100);
  });

  it('тело сплющено по вертикали', () => {
    const view = holoView(asteroidShape(asteroidSeed('p1')), 0, 0, 100);
    const xs = view.outline.map((point) => point.x);
    const ys = view.outline.map((point) => point.y);
    const width = Math.max(...xs) - Math.min(...xs);
    const height = Math.max(...ys) - Math.min(...ys);
    expect(height).toBeLessThan(width);
    expect(height / width).toBeLessThan(0.8);
    expect(height / width).toBeCloseTo(ASTEROID_SQUASH, 1);
  });

  it('кратеры проецируются тем же сплющиванием, что и узлы', () => {
    const shape = asteroidShape(asteroidSeed('p1'));
    const radius = 100;
    const view = holoView(shape, 0, 0, radius);
    shape.craters.forEach((crater, index) => {
      const projected = view.craters[index];
      expect(projected.x).toBeCloseTo(crater.x * radius, 9);
      expect(projected.y).toBeCloseTo(crater.y * radius * ASTEROID_SQUASH, 9);
      expect(projected.rx).toBeCloseTo(crater.r * radius, 9);
      expect(projected.ry).toBeCloseTo((crater.ry ?? crater.r) * radius * ASTEROID_SQUASH, 9);
    });
  });

  it('изображение ложится на тело: центр картинки совпадает с центром астероида', () => {
    const radius = 72;
    const rect = asteroidArtRect(180, 161, radius);
    // Тело на картинке — круг радиуса ASTEROID_ART.radius от её центра.
    expect(rect.width * ASTEROID_ART.radius).toBeCloseTo(radius, 9);
    expect(rect.height).toBeCloseTo(rect.width * ASTEROID_SQUASH, 9);
    expect(rect.x + ASTEROID_ART.cx * rect.width).toBeCloseTo(180, 9);
    expect(rect.y + ASTEROID_ART.cy * rect.height).toBeCloseTo(161, 9);
  });

  it('области месторождений накрывают свои узлы, а чужие узлы в них не попадают', () => {
    const shape = asteroidShape(asteroidSeed('p1'));
    const view = holoView(shape, 0, 0, 154);
    view.regions.forEach((region, index) => {
      expect(region.length).toBeGreaterThanOrEqual(3);
      expect(insidePolygon(region, view.nodes[index])).toBe(true);
      view.nodes.forEach((node, other) => {
        if (other !== index) expect(insidePolygon(region, node)).toBe(false);
      });
    });
  });
});

describe('разведение узлов', () => {
  for (const layout of LAYOUTS) {
    it(`в раскладке «${layout.name}» экранные координаты держат минимальную дистанцию`, () => {
      const view = viewOf(layout);
      // Фактическая геометрия раскладки: каждая пара узлов не ближе инварианта.
      for (let i = 0; i < view.nodes.length; i++) {
        for (let j = i + 1; j < view.nodes.length; j++) {
          expect(distanceBetween(view, i, j)).toBeGreaterThanOrEqual(ASTEROID_NODE_MIN_SCREEN * layout.radius);
        }
      }
    });

    it(`в раскладке «${layout.name}» зоны нажатия соседних жил не пересекаются`, () => {
      const view = viewOf(layout);
      const veinRadius = veinRadiusOf(layout);
      // Худший случай — большая жила: её зона тоже не заходит на соседа.
      const hit = veinHitRadius(view, veinRadius, ASTEROID_BIG_SCALE);
      expect(hit * 2).toBeLessThanOrEqual(minNodeDistance(view));
      for (let i = 0; i < view.nodes.length; i++) {
        for (let j = i + 1; j < view.nodes.length; j++) {
          expect(hit + hit).toBeLessThanOrEqual(distanceBetween(view, i, j));
        }
      }
    });

    it(`в раскладке «${layout.name}» ореол большой жилы не меньше обычного`, () => {
      const view = viewOf(layout);
      const veinRadius = veinRadiusOf(layout);
      const bound = neighbourCoreBound(view, veinRadius);
      for (let index = 0; index < view.nodes.length; index++) {
        const normal = haloRadius(view, index, veinRadius, 1, bound);
        const big = haloRadius(view, index, veinRadius, ASTEROID_BIG_SCALE, bound);
        expect(big).toBeGreaterThanOrEqual(normal);
      }
    });

    it(`в раскладке «${layout.name}» ореол места не накрывает ядро соседа`, () => {
      const view = viewOf(layout);
      const veinRadius = veinRadiusOf(layout);
      const bound = neighbourCoreBound(view, veinRadius);
      for (let index = 0; index < view.nodes.length; index++) {
        const neighbour = nearestNeighbour(view, index);
        if (neighbour < 0) continue;
        // Худший случай: ореол большой жилы и ядро большой жилы соседа.
        const halo = haloRadius(view, index, veinRadius, ASTEROID_BIG_SCALE, bound);
        const neighbourCore = coreRadius(view, neighbour, veinRadius, ASTEROID_BIG_SCALE, bound);
        expect(halo + neighbourCore).toBeLessThanOrEqual(distanceBetween(view, index, neighbour));
      }
    });

    it(`в раскладке «${layout.name}» зона нажатия меги не меньше её видимого ядра`, () => {
      const view = viewOf(layout);
      const veinRadius = veinRadiusOf(layout);
      const bound = neighbourCoreBound(view, veinRadius);
      for (let spot = 0; spot < view.nodes.length; spot++) {
        const hit = megaHitRadius(view, spot, veinRadius);
        const core = megaCoreRadius(view, spot, veinRadius, ASTEROID_BIG_SCALE * ASTEROID_CORE_RATIO);
        // Весь золотой диск тапается.
        expect(hit).toBeGreaterThanOrEqual(core);
        // И мега не накрывает ядро соседней жилы.
        const neighbour = nearestNeighbour(view, spot);
        if (neighbour < 0) continue;
        const neighbourCore = coreRadius(view, neighbour, veinRadius, ASTEROID_BIG_SCALE, bound);
        expect(core + neighbourCore).toBeLessThanOrEqual(distanceBetween(view, spot, neighbour));
      }
    });

    it(`в раскладке «${layout.name}» зона нажатия меги не достаёт до соседних жил`, () => {
      const view = viewOf(layout);
      const veinRadius = veinRadiusOf(layout);
      const limit = minNodeDistance(view) / 2;
      for (let spot = 0; spot < view.nodes.length; spot++) {
        const mega = megaHitRadius(view, spot, veinRadius);
        const neighbour = nodeNeighbourDistance(view, spot);
        // Мега лежит поверх соседей, но её зона нажатия не заходит на их зоны.
        expect(mega + limit).toBeLessThanOrEqual(neighbour);
      }
    });

    it(`в раскладке «${layout.name}» узлы остаются внутри тела`, () => {
      const view = viewOf(layout);
      for (const node of view.nodes) expect(insidePolygon(view.outline, node)).toBe(true);
    });
  }
});

describe('мега-жила и зоны нажатия', () => {
  for (const layout of LAYOUTS) {
    it(`в раскладке «${layout.name}» кольцо мега-жилы равно её зоне нажатия`, () => {
      const view = viewOf(layout);
      const veinRadius = veinRadiusOf(layout);
      for (let spot = 0; spot < view.nodes.length; spot++) {
        const geometry = megaGeometry(view, spot, veinRadius);
        // Видимое кольцо и зона нажатия — одна величина: тап по кольцу попадает в мегу.
        expect(geometry.ring).toBe(geometry.hit);
        // Зона накрывает плотное ядро «М» целиком.
        expect(geometry.hit).toBeGreaterThanOrEqual(geometry.core);
        // Регрессия раунда 3: кольцо было veinRadius * 2.4 — втрое больше зоны.
        expect(geometry.ring).toBeLessThan(veinRadius * 2.4);
        // И золото не накрывает ядро соседней жилы.
        const neighbour = nearestNeighbour(view, spot);
        if (neighbour >= 0) {
          const neighbourCore = coreRadius(view, neighbour, veinRadius, ASTEROID_BIG_SCALE, neighbourCoreBound(view, veinRadius));
          expect(geometry.ring + neighbourCore).toBeLessThanOrEqual(distanceBetween(view, spot, neighbour));
        }
      }
    });

    it(`в раскладке «${layout.name}» пульс меги не выходит за зону нажатия`, () => {
      const view = viewOf(layout);
      const veinRadius = veinRadiusOf(layout);
      for (let spot = 0; spot < view.nodes.length; spot++) {
        const geometry = megaGeometry(view, spot, veinRadius);
        // Пульсирует визуальное кольцо без зоны нажатия: в любой фазе пульса
        // видимое кольцо не выходит за радиус зоны, поэтому тап по нему попадает в мегу.
        for (let step = 0; step <= 10; step++) {
          const scale = ASTEROID_MEGA_PULSE_MIN + ((ASTEROID_MEGA_PULSE_MAX - ASTEROID_MEGA_PULSE_MIN) * step) / 10;
          expect(geometry.ring * scale).toBeLessThanOrEqual(geometry.hit);
        }
        // Зона меги и зона соседней жилы не пересекаются: пока пульс масштабировал
        // объект с зоной нажатия, зона выходила на соседей и забирала их тапы.
        const neighbourHit = veinHitRadius(view, veinRadius, ASTEROID_BIG_SCALE);
        expect(geometry.hit + neighbourHit).toBeLessThanOrEqual(nodeNeighbourDistance(view, spot));
      }
    });

    it(`в раскладке «${layout.name}» зона нажатия обычной жилы накрывает её ядро`, () => {
      const view = viewOf(layout);
      const veinRadius = veinRadiusOf(layout);
      const bound = neighbourCoreBound(view, veinRadius);
      for (let index = 0; index < view.nodes.length; index++) {
        for (const scale of [1, ASTEROID_BIG_SCALE]) {
          // Клик должен попадать в жилу: зона нажатия не меньше видимого ядра.
          expect(veinHitRadius(view, veinRadius, scale)).toBeGreaterThanOrEqual(
            coreRadius(view, index, veinRadius, scale, bound)
          );
        }
      }
    });
  }
});
