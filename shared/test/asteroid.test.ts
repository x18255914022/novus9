import { describe, expect, it } from 'vitest';
import { MAX_VEINS } from '../src/config';
import {
  ASTEROID_NODE_MIN_DISTANCE,
  ASTEROID_NODE_RADIUS,
  asteroidNodeCount,
  asteroidSeed,
  asteroidShape,
  asteroidStartingNodes
} from '../src/asteroid';
import { fallbackNodes } from '../src/asteroid/nodes';
import type { AsteroidNode } from '../src/asteroid';

/** Вершины контура в координатах формы. */
function outlinePolygon(shape: { outline: { angle: number; radius: number }[] }): AsteroidNode[] {
  return shape.outline.map((point) => ({ x: Math.cos(point.angle) * point.radius, y: Math.sin(point.angle) * point.radius }));
}

/** Точка внутри многоугольника: алгоритм чётного числа пересечений. */
function insidePolygon(polygon: AsteroidNode[], point: AsteroidNode): boolean {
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

/** Площадь многоугольника. */
function polygonArea(polygon: AsteroidNode[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/** Расстояние от точки до ближайшей стороны многоугольника. */
function edgeDistance(polygon: AsteroidNode[], point: AsteroidNode): number {
  let min = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const t = length > 0 ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length)) : 0;
    min = Math.min(min, Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)));
  }
  return min;
}

describe('форма астероида', () => {
  it('один сид даёт одну и ту же форму', () => {
    const seed = asteroidSeed('player-1');
    const first = asteroidShape(seed);
    const second = asteroidShape(seed);
    expect(first.outline).toEqual(second.outline);
    expect(first.craters).toEqual(second.craters);
    expect(first.nodes).toEqual(second.nodes);
    expect(first.regions).toEqual(second.regions);
    expect(first.heightAt(0.3, -0.2)).toBe(second.heightAt(0.3, -0.2));
  });

  it('тело голограммы одно на всех: сид не меняет форму', () => {
    const first = asteroidShape(asteroidSeed('player-1'));
    const second = asteroidShape(asteroidSeed('player-2'));
    expect(first.outline).toEqual(second.outline);
    expect(first.craters).toEqual(second.craters);
    expect(first.nodes).toEqual(second.nodes);
    expect(first.regions).toEqual(second.regions);
    expect(asteroidSeed('player-1')).not.toBe(asteroidSeed('player-2'));
  });

  it('разметка: 13 кратеров-месторождений и столько же узлов и областей', () => {
    const shape = asteroidShape(asteroidSeed('player-1'));
    expect(shape.nodes).toHaveLength(13);
    expect(shape.craters).toHaveLength(shape.nodes.length);
    expect(shape.regions).toHaveLength(shape.nodes.length);
    expect(shape.nodes.length).toBeGreaterThanOrEqual(MAX_VEINS + 1);
    expect(asteroidNodeCount(asteroidSeed('player-42'))).toBe(shape.nodes.length);
  });

  it('узлы стоят в центрах кратеров', () => {
    const shape = asteroidShape(asteroidSeed('player-1'));
    shape.nodes.forEach((node, index) => {
      const crater = shape.craters[index];
      expect(node.x).toBe(crater.x);
      expect(node.y).toBe(crater.y);
      expect(crater.r).toBeGreaterThan(0);
      expect(crater.ry ?? crater.r).toBeGreaterThan(0);
    });
  });

  it('узлы стоят не ближе минимальной дистанции друг к другу', () => {
    const shape = asteroidShape(asteroidSeed('player-42'));
    for (let i = 0; i < shape.nodes.length; i++) {
      for (let j = i + 1; j < shape.nodes.length; j++) {
        const distance = Math.hypot(shape.nodes[i].x - shape.nodes[j].x, shape.nodes[i].y - shape.nodes[j].y);
        expect(distance).toBeGreaterThanOrEqual(ASTEROID_NODE_MIN_DISTANCE - 1e-9);
      }
    }
  });

  it('узлы лежат внутри контура тела', () => {
    const shape = asteroidShape(asteroidSeed('player-42'));
    const polygon = outlinePolygon(shape);
    for (const node of shape.nodes) expect(insidePolygon(polygon, node)).toBe(true);
  });

  it('стартовые узлы — два разных индекса', () => {
    const seed = asteroidSeed('player-42');
    const nodes = asteroidStartingNodes(seed);
    expect(nodes).toEqual([0, 1]);
    expect(new Set(nodes).size).toBe(2);
    expect(asteroidNodeCount(seed)).toBeGreaterThanOrEqual(2);
  });

  it('стартовые узлы указывают на разные места формы', () => {
    const seed = asteroidSeed('player-42');
    const shape = asteroidShape(seed);
    const nodes = asteroidStartingNodes(seed);
    for (const index of nodes) {
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(shape.nodes.length);
    }
    const [first, second] = nodes.map((index) => shape.nodes[index]);
    expect(first).not.toEqual(second);
  });

  it('области разбивают тело: каждая содержит свой узел, площади сходятся', () => {
    const shape = asteroidShape(asteroidSeed('player-1'));
    const polygon = outlinePolygon(shape);
    const outlineArea = polygonArea(polygon);
    let totalArea = 0;
    shape.regions.forEach((region, index) => {
      expect(region.spot).toBe(index);
      expect(region.points.length).toBeGreaterThanOrEqual(3);
      expect(insidePolygon(region.points, shape.nodes[index])).toBe(true);
      // Чужие узлы в область не попадают: у каждого месторождения своя область.
      shape.nodes.forEach((node, other) => {
        if (other !== index) expect(insidePolygon(region.points, node)).toBe(false);
      });
      totalArea += polygonArea(region.points);
    });
    // Сумма площадей равна площади контура: области покрывают тело без дыр и перекрытий.
    expect(totalArea).toBeCloseTo(outlineArea, 2);
  });

  it('области покрывают тело без дыр и перекрытий', () => {
    const shape = asteroidShape(asteroidSeed('player-1'));
    const polygon = outlinePolygon(shape);
    const xs = polygon.map((point) => point.x);
    const ys = polygon.map((point) => point.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const steps = 32;
    for (let gy = 0; gy < steps; gy++) {
      for (let gx = 0; gx < steps; gx++) {
        const point = {
          x: minX + ((gx + 0.5) / steps) * (maxX - minX),
          y: minY + ((gy + 0.5) / steps) * (maxY - minY)
        };
        if (!insidePolygon(polygon, point)) continue;
        // Точки на границе областей не считаем: они принадлежат сразу двум соседям.
        if (shape.regions.some((region) => edgeDistance(region.points, point) < 1e-4)) continue;
        const hits = shape.regions.filter((region) => insidePolygon(region.points, point)).length;
        expect(hits).toBe(1);
      }
    }
  });

  it('рельеф не подмешивается: изображение несёт свет и объём само', () => {
    const shape = asteroidShape(asteroidSeed('player-1'));
    expect(shape.heightAt(0, 0)).toBe(0);
    expect(shape.heightAt(0.4, -0.3)).toBe(0);
    expect(shape.heightAt(-0.7, 0.6)).toBe(0);
  });
});

/** Самая тесная конфигурация кратеров, которую нашёл поиск: пять больших кратеров, закрывающих центр. */
const HEAVY_CRATERS = [
  { x: 0.34594753716603627, y: 0.24923372382066006, r: 0.20793805907480417 },
  { x: -0.2838600495718084, y: -0.22708045835315907, r: 0.22746572953648864 },
  { x: -0.227582085087705, y: 0.3463156478949314, r: 0.2235805036779493 },
  { x: 0.32606843180497325, y: -0.15251091534820482, r: 0.22963437775149942 },
  { x: -0.5682710125320132, y: -0.003768889095987424, r: 0.16595765125937761 }
];

describe('резервное размещение узлов', () => {
  it('размещает нужное число узлов, когда места заняты кратерами', () => {
    expect(fallbackNodes(HEAVY_CRATERS, 13)).toHaveLength(13);
  });

  it('соблюдает зазор до кратера, между узлами и радиус астероида', () => {
    const nodes = fallbackNodes(HEAVY_CRATERS, 13);
    for (const node of nodes) {
      for (const crater of HEAVY_CRATERS) {
        expect(Math.hypot(crater.x - node.x, crater.y - node.y)).toBeGreaterThanOrEqual(crater.r * 1.4 - 1e-9);
      }
      expect(Math.hypot(node.x, node.y)).toBeLessThanOrEqual(ASTEROID_NODE_RADIUS);
    }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const distance = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
        expect(distance).toBeGreaterThanOrEqual(ASTEROID_NODE_MIN_DISTANCE - 1e-9);
      }
    }
  });

  it('детерминирован: те же кратеры дают те же узлы', () => {
    expect(fallbackNodes(HEAVY_CRATERS, 13)).toEqual(fallbackNodes(HEAVY_CRATERS, 13));
  });

  it('не мешает уже выбранным узлам', () => {
    const taken = [{ x: -0.7, y: 0.2 }];
    const nodes = fallbackNodes(HEAVY_CRATERS, 3, taken);
    expect(nodes).toHaveLength(3);
    for (const node of nodes) {
      const distance = Math.hypot(node.x - taken[0].x, node.y - taken[0].y);
      expect(distance).toBeGreaterThanOrEqual(ASTEROID_NODE_MIN_DISTANCE - 1e-9);
    }
  });

  it('падает громко, когда разместить узлы невозможно', () => {
    expect(() => fallbackNodes([{ x: 0, y: 0, r: 5 }], 13)).toThrow(/не удалось разместить/);
  });
});
